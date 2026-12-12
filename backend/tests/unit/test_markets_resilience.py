"""Being a polite client: backoff on 429/418, no redirects, capped bodies, a resting v7 quote and a budgeted spark."""

from __future__ import annotations

import gzip
import json
from collections import Counter
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from kaptan.markets import net as net_module
from kaptan.markets.feeds import Feeds
from kaptan.markets.net import Net, ProviderError, real_client
from kaptan.markets.yahoo_quote import QUOTE_REST, YahooQuotes

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "markets"
SPARK_BODY = json.loads((FIXTURES / "yahoo_spark.json").read_text(encoding="utf-8"))
#: Thursday 10 December 2026, 14:31 UTC: BIST, the US and FX are all open.
ALL_OPEN = datetime(2026, 12, 10, 14, 31, tzinfo=UTC)


class Clock:
    def __init__(self, at: datetime = ALL_OPEN) -> None:
        self.at = at

    def __call__(self) -> datetime:
        return self.at

    def advance(self, seconds: float) -> None:
        self.at += timedelta(seconds=seconds)


def make_net(handler: Callable[[httpx.Request], httpx.Response], clock: Clock, **client: object) -> Net:
    return Net(httpx.AsyncClient(transport=httpx.MockTransport(handler), **client), now=clock)  # type: ignore[arg-type]


def wait_s(net: Net, clock: Clock, provider: str = "p") -> float:
    until = net.cool_until(provider)
    return 0.0 if until is None else (until - clock()).total_seconds()


# ── net.py: 418 like 429, Retry-After, exponential backoff ──────────────────────────────────────────────────


async def test_binance_418_cools_down_like_a_429() -> None:
    clock = Clock()
    net = make_net(lambda r: httpx.Response(418 if r.url.path == "/ban" else 200, json={}), clock)
    with pytest.raises(ProviderError, match="418"):
        await net.get("p", "https://h/ban")
    assert wait_s(net, clock) == 60
    with pytest.raises(ProviderError, match="cooling"):
        await net.get("p", "https://h/ok")
    await net.aclose()


async def test_consecutive_refusals_double_the_wait_up_to_thirty_minutes() -> None:
    clock = Clock()
    status = {"code": 429}
    net = make_net(lambda r: httpx.Response(status["code"], json={}), clock)
    waits = []
    for _ in range(7):
        with pytest.raises(ProviderError):
            await net.get("p", "https://h/x")
        waits.append(wait_s(net, clock))
        clock.advance(waits[-1])
    assert waits == [60, 120, 240, 480, 960, 1800, 1800]
    status["code"] = 200
    await net.get("p", "https://h/x")  # a success resets the backoff
    status["code"] = 429
    with pytest.raises(ProviderError):
        await net.get("p", "https://h/x")
    assert wait_s(net, clock) == 60
    await net.aclose()


async def test_a_long_retry_after_is_honoured() -> None:
    clock = Clock()
    net = make_net(lambda r: httpx.Response(429, headers={"Retry-After": "600"}), clock)
    with pytest.raises(ProviderError):
        await net.get("p", "https://h/x")
    assert wait_s(net, clock) == 600
    clock.advance(601)
    with pytest.raises(ProviderError, match="429"):
        await net.get("p", "https://h/x")
    await net.aclose()


# ── net.py: no redirects, capped bodies ────────────────────────────────────────────────────────────────────


async def test_redirects_are_never_followed() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.host)
        return httpx.Response(302, headers={"Location": "https://evil.example/x"})

    assert real_client().follow_redirects is False
    net = make_net(handler, Clock(), follow_redirects=True)
    with pytest.raises(ProviderError, match="302"):
        await net.get_json("p", "https://h/x")
    assert seen == ["h"]
    await net.aclose()


async def test_bodies_are_capped_even_without_a_length(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(net_module, "MAX_BODY_BYTES", 1000)

    async def endless() -> AsyncIterator[bytes]:
        for _ in range(100):
            yield b"x" * 100

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/stream":
            return httpx.Response(200, content=endless())
        return httpx.Response(200, content=b"y" * 2000)

    net = make_net(handler, Clock())
    for path in ("/stream", "/big"):
        with pytest.raises(ProviderError, match="too large"):
            await net.get("p", f"https://h{path}")
    await net.aclose()


async def test_compressed_answers_still_parse() -> None:
    body = gzip.compress(json.dumps({"ok": [1, 2]}).encode())

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, content=body, headers={"Content-Encoding": "gzip", "Content-Type": "application/json"}
        )

    net = make_net(handler, Clock())
    assert await net.get_json("p", "https://h/x") == {"ok": [1, 2]}
    await net.aclose()


# ── yahoo_quote.py: a refusal after a fresh crumb rests v7 quote for 20 minutes ─────────────────────────────


def refusing_yahoo(calls: list[tuple[datetime, str, str]], clock: Clock) -> Callable[[httpx.Request], httpx.Response]:
    """Yahoo refuses v7 quote for good (consent wall) but answers spark; gold-api answers too."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        calls.append((clock(), request.url.host, path.rsplit("/", 1)[-1] + "?" + request.url.params.get("symbols", "")))
        if request.url.host == "fc.yahoo.com":
            return httpx.Response(404)
        if path.endswith("getcrumb"):
            return httpx.Response(200, text="crumb1")
        if path.endswith("/v7/finance/quote"):
            return httpx.Response(401, json={})
        if path.endswith("/v7/finance/spark"):
            return httpx.Response(200, json=SPARK_BODY)
        return httpx.Response(200, json={"price": 3731.42, "updatedAt": clock().isoformat()})

    return handler


async def test_a_refused_quote_rests_for_twenty_minutes() -> None:
    calls: list[tuple[datetime, str, str]] = []
    clock = Clock()
    source = YahooQuotes(make_net(refusing_yahoo(calls, clock), clock), now=clock)
    with pytest.raises(ProviderError, match="refused"):
        await source.fetch(["AAPL"])
    assert source.resting
    before = len(calls)
    clock.advance(QUOTE_REST.total_seconds() - 1)
    with pytest.raises(ProviderError, match="resting"):
        await source.fetch(["AAPL"])
    assert len(calls) == before  # nothing went out
    clock.advance(2)
    assert not source.resting
    with pytest.raises(ProviderError, match="refused"):
        await source.fetch(["AAPL"])
    assert len(calls) > before


async def test_the_spark_fallback_stays_within_six_calls_a_minute() -> None:
    """The hub's schedule (each feed refreshed when its age limit passes) for 10 minutes with v7 quote refused."""
    calls: list[tuple[datetime, str, str]] = []
    clock = Clock()
    feeds = Feeds(make_net(refusing_yahoo(calls, clock), clock), now=clock)
    feeds.set_bist_codes([f"C{i:03d}" for i in range(630)])
    specs = {name: spec for name, spec in feeds.specs().items() if name != "kripto"}
    last: dict[str, datetime] = {}
    for _ in range(600):
        now = clock()
        for name, spec in specs.items():
            if name not in last or (now - last[name]).total_seconds() >= spec.max_age_s(now):
                await spec.fetch()
                last[name] = now
        clock.advance(1)
    yahoo = [(at, what) for at, host, what in calls if host.endswith("yahoo.com")]
    per_minute = Counter(int((at - ALL_OPEN).total_seconds() // 60) for at, _ in yahoo)
    assert max(n for minute, n in per_minute.items() if minute >= 1) <= 6, per_minute
    assert sum(1 for _, what in yahoo if what.startswith("quote")) == 2  # one refusal, one after a fresh crumb
    bist_rounds = [what for _, what in yahoo if what.startswith("spark?") and "XU100.IS" in what]
    assert bist_rounds[0].startswith("spark?XU100.IS,XU030.IS,C000")  # the indices first
    asked = [what for _, what in yahoo if what.startswith("spark?") and ".IS" in what]
    assert len(set(asked)) == len(asked)  # the longest-unasked symbols each round: no chunk repeats in 10 minutes
