"""The markets HTTP layer and Yahoo's crumb: the order of calls, one refresh on 401, cooling down after a 429."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from kaptan.markets import net as net_module
from kaptan.markets import yahoo_quote
from kaptan.markets.net import Net, ProviderError, open_client
from kaptan.markets.yahoo_quote import YahooQuotes

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "markets"
QUOTE_BODY = json.loads((FIXTURES / "yahoo_quote.json").read_text(encoding="utf-8"))
REFUSED_BODY = json.loads((FIXTURES / "yahoo_quote_401.json").read_text(encoding="utf-8"))


class FakeClock:
    def __init__(self) -> None:
        self.at = datetime(2026, 12, 12, 9, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.at

    def advance(self, seconds: float) -> None:
        self.at += timedelta(seconds=seconds)


Handler = Callable[[httpx.Request], httpx.Response]


def make_net(handler: Handler, clock: FakeClock) -> Net:
    return Net(httpx.AsyncClient(transport=httpx.MockTransport(handler)), now=clock)


def step(request: httpx.Request) -> str:
    return {"fc.yahoo.com": "cookie"}.get(request.url.host) or request.url.path.rsplit("/", 1)[-1]


class Yahoo:
    """Answers the crumb flow; `quote_statuses` is consumed one per quote call (then 200)."""

    def __init__(self, quote_statuses: list[int] | None = None, crumb: str = "Ab3dEf.gH1/") -> None:
        self.calls: list[str] = []
        self.quote_statuses = list(quote_statuses or [])
        self.crumb = crumb
        self.symbols: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        name = step(request)
        self.calls.append(name)
        if name == "cookie":
            return httpx.Response(404, headers={"Set-Cookie": "A3=d=fake; Domain=.yahoo.com; Path=/"})
        if name == "getcrumb":
            return httpx.Response(200, text=self.crumb)
        status = self.quote_statuses.pop(0) if self.quote_statuses else 200
        self.symbols.append(request.url.params["symbols"])
        assert request.url.params["crumb"] == self.crumb
        return httpx.Response(status, json=REFUSED_BODY if status == 401 else QUOTE_BODY)


async def test_first_call_gets_cookie_then_crumb_then_quotes() -> None:
    yahoo, clock = Yahoo(), FakeClock()
    quotes = await YahooQuotes(make_net(yahoo, clock), now=clock).fetch(["THYAO.IS", "AAPL", "THYAO.IS"])
    assert yahoo.calls == ["cookie", "getcrumb", "quote"]
    assert yahoo.symbols == ["THYAO.IS,AAPL"]
    assert "AAPL" in quotes


async def test_crumb_is_reused_until_refused() -> None:
    yahoo, clock = Yahoo(), FakeClock()
    source = YahooQuotes(make_net(yahoo, clock), now=clock)
    await source.fetch(["AAPL"])
    await source.fetch(["AAPL"])
    assert yahoo.calls == ["cookie", "getcrumb", "quote", "quote"]


async def test_a_401_refreshes_cookie_and_crumb_once_then_retries() -> None:
    yahoo, clock = Yahoo([401]), FakeClock()
    quotes = await YahooQuotes(make_net(yahoo, clock), now=clock).fetch(["AAPL"])
    assert yahoo.calls == ["cookie", "getcrumb", "quote", "cookie", "getcrumb", "quote"]
    assert "AAPL" in quotes


async def test_refused_twice_is_a_provider_error() -> None:
    yahoo, clock = Yahoo([401, 403]), FakeClock()
    with pytest.raises(ProviderError, match="refused"):
        await YahooQuotes(make_net(yahoo, clock), now=clock).fetch(["AAPL"])
    assert yahoo.calls.count("quote") == 2


async def test_other_errors_and_bad_json() -> None:
    clock = FakeClock()
    with pytest.raises(ProviderError, match="HTTP 500"):
        await YahooQuotes(make_net(Yahoo([500]), clock), now=clock).fetch(["AAPL"])

    def not_json(request: httpx.Request) -> httpx.Response:
        if step(request) == "quote":
            return httpx.Response(200, text="<html>")
        return Yahoo()(request)

    with pytest.raises(ProviderError, match="not JSON"):
        await YahooQuotes(make_net(not_json, clock), now=clock).fetch(["AAPL"])


async def test_a_bad_crumb_waits_five_minutes_before_the_next_try() -> None:
    yahoo, clock = Yahoo(crumb="<html>consent</html>"), FakeClock()
    source = YahooQuotes(make_net(yahoo, clock), now=clock)
    with pytest.raises(ProviderError, match="crumb"):
        await source.fetch(["AAPL"])
    with pytest.raises(ProviderError, match="waiting"):
        await source.fetch(["AAPL"])
    assert yahoo.calls == ["cookie", "getcrumb"]
    clock.advance(301)
    yahoo.crumb = "Fresh1"
    await source.fetch(["AAPL"])
    assert yahoo.calls[-3:] == ["cookie", "getcrumb", "quote"]


async def test_many_symbols_go_in_chunks(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(yahoo_quote, "CHUNK", 2)
    yahoo, clock = Yahoo(), FakeClock()
    await YahooQuotes(make_net(yahoo, clock), now=clock).fetch(["A", "B", "C"])
    assert yahoo.symbols == ["A,B", "C"]


async def test_a_429_cools_the_provider_down() -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if request.url.host == "slow.example":
            return httpx.Response(429, headers={"Retry-After": "30"})
        return httpx.Response(200, json={"ok": True})

    clock = FakeClock()
    net = make_net(handler, clock)
    with pytest.raises(ProviderError, match="429"):
        await net.get_json("p", "https://slow.example/x")
    with pytest.raises(ProviderError, match="cooling"):
        await net.get_json("p", "https://slow.example/x")
    assert await net.get_json("other", "https://fine.example/x") == {"ok": True}
    clock.advance(31)
    with pytest.raises(ProviderError, match="cooling"):  # a short Retry-After never undercuts the 60 s backoff
        await net.get_json("p", "https://slow.example/x")
    clock.advance(30)
    assert calls == ["slow.example", "fine.example"]
    with pytest.raises(ProviderError):
        await net.get_json("p", "https://slow.example/x")
    assert calls[-1] == "slow.example"
    await net.aclose()


async def test_get_json_statuses_and_transport_errors() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/missing":
            return httpx.Response(404)
        if path == "/broken":
            return httpx.Response(503)
        if path == "/html":
            return httpx.Response(200, text="<html>")
        if path == "/429":
            return httpx.Response(429, headers={"Retry-After": "soon"})
        raise httpx.ConnectError("down", request=request)

    clock = FakeClock()
    net = make_net(handler, clock)
    assert await net.get_json("p", "https://h/missing") is None
    with pytest.raises(ProviderError, match="503"):
        await net.get_json("p", "https://h/broken")
    with pytest.raises(ProviderError, match="not JSON"):
        await net.get_json("p", "https://h/html")
    with pytest.raises(ProviderError, match="ConnectError"):
        await net.get_json("p", "https://h/down")
    with pytest.raises(ProviderError, match="429"):
        await net.get_json("q", "https://h/429")
    clock.advance(59)
    with pytest.raises(ProviderError, match="cooling"):  # default cool-down: 60 s
        await net.get_json("q", "https://h/missing")
    assert net.requests == 5


async def test_open_client_respects_the_live_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(net_module, "fake_client", None)
    assert open_client(live=False) is None
    real = open_client(live=True)
    assert isinstance(real, httpx.AsyncClient)
    await real.aclose()
    fake = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200)))
    monkeypatch.setattr(net_module, "fake_client", lambda: fake)
    assert open_client(live=False) is fake
    await fake.aclose()


def test_crumb_shape() -> None:
    assert yahoo_quote._looks_like_crumb("Ab3dEf.gH1/")
    assert not yahoo_quote._looks_like_crumb("")
    assert not yahoo_quote._looks_like_crumb("x" * 65)
    assert not yahoo_quote._looks_like_crumb('{"finance": 1}')
