"""The jobs' polite HTTP (gap per site) and the Yahoo summary client (crumb, refusal, 404, bad JSON)."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from kaptan.markets import net as markets_net
from kaptan.markets.net import Net, ProviderError
from kaptan.opinions.fetch import Fetcher, open_fetcher
from kaptan.opinions.yahoo_consensus import YahooSummary

NOW = datetime(2026, 12, 12, 16, 30, tzinfo=UTC)


def net_of(handler: Callable[[httpx.Request], httpx.Response]) -> Net:
    return Net(httpx.AsyncClient(transport=httpx.MockTransport(handler)), now=lambda: NOW)


async def test_fetcher_keeps_a_gap_per_site_and_reads_statuses() -> None:
    slept: list[float] = []
    clock = iter([0.0, 0.5, 0.5, 10.0])

    async def sleep(s: float) -> None:
        slept.append(s)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response({"/ok": 200, "/missing": 404}.get(request.url.path, 500), text="sayfa")

    f = Fetcher(net_of(handler), gaps={"a": 2.0}, sleep=sleep, clock=lambda: next(clock))
    assert await f.text("a", "https://x.test/ok") == "sayfa"
    assert await f.text("a", "https://x.test/missing") is None
    assert slept == [1.5]  # the second call waited for the rest of the 2 s gap
    with pytest.raises(ProviderError):
        await f.text("b", "https://x.test/broken")
    await f.aclose()


async def test_open_fetcher_is_offline_without_prices(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(markets_net, "fake_client", None)
    assert open_fetcher(live=False, now=lambda: NOW) is None
    live = open_fetcher(live=True, now=lambda: NOW)
    assert isinstance(live, Fetcher)
    await live.aclose()


def yahoo(responses: dict[str, list[httpx.Response]], seen: list[str]) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        if request.url.host == "fc.yahoo.com":
            return httpx.Response(404)
        if request.url.path.endswith("/getcrumb"):
            return httpx.Response(200, text="crumb1")
        queue = responses.get(request.url.path.rsplit("/", 1)[-1], [])
        return queue.pop(0) if queue else httpx.Response(200, json={"spark": {"result": []}})

    return handler


async def summary_client(responses: dict[str, list[httpx.Response]], seen: list[str]) -> YahooSummary:
    paced: list[str] = []

    async def pace(provider: str) -> None:
        paced.append(provider)

    return YahooSummary(net_of(yahoo(responses, seen)), now=lambda: NOW, pace=pace)


async def test_summary_retries_once_with_a_fresh_crumb() -> None:
    seen: list[str] = []
    ok: dict[str, Any] = {"quoteSummary": {"result": [], "error": None}}
    ys = await summary_client({"KRGUS": [httpx.Response(401), httpx.Response(200, json=ok)]}, seen)
    assert await ys.summary("KRGUS", "financialData") == ok
    assert sum(p.endswith("/getcrumb") for p in seen) == 2


async def test_summary_answers_none_or_errors() -> None:
    seen: list[str] = []
    ys = await summary_client(
        {
            "ZZTOP": [httpx.Response(404)],
            "BAD": [httpx.Response(500)],
            "TEXT": [httpx.Response(200, text="<html>")],
            "NO": [httpx.Response(403), httpx.Response(403)],
        },
        seen,
    )
    assert await ys.summary("ZZTOP", "financialData") is None
    for symbol in ("BAD", "TEXT", "NO"):
        with pytest.raises(ProviderError):
            await ys.summary(symbol, "financialData")


async def test_daily_closes_in_chunks_of_twenty() -> None:
    seen: list[str] = []
    ys = await summary_client({}, seen)
    assert await ys.daily_closes([f"S{i}" for i in range(25)]) == {}
    assert sum(p.endswith("/spark") for p in seen) == 2
