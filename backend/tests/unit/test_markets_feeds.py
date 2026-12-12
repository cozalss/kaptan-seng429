"""Feeds: Yahoo quote → spark fallback, gold that fails alone, offline feeds, age limits; sparklines and charts."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

from kaptan.markets.cache import TtlCache
from kaptan.markets.catalog import find, us_stock
from kaptan.markets.charts import Sparks, anchored, load_chart, scaled
from kaptan.markets.feeds import Feeds, bist_max_age, crypto_max_age, fx_max_age, us_max_age
from kaptan.markets.models import Point, Series
from kaptan.markets.net import Net

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "markets"
NOW = datetime(2026, 12, 11, 11, 0, tzinfo=UTC)  # Friday 14:00 Istanbul


def fixture(name: str) -> object:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def make_feeds(handler: Callable[[httpx.Request], httpx.Response]) -> tuple[Feeds, Net]:
    net = Net(httpx.AsyncClient(transport=httpx.MockTransport(handler)), now=lambda: NOW)
    return Feeds(net, now=lambda: NOW), net


def refused_quote(calls: list[str]) -> Callable[[httpx.Request], httpx.Response]:
    """Yahoo refuses v7 quote (consent wall) but serves spark; Binance and gold answer from fixtures."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        calls.append(path)
        if request.url.host == "fc.yahoo.com":
            return httpx.Response(404)
        if path.endswith("getcrumb"):
            return httpx.Response(200, text="crumb1")
        if path.endswith("/v7/finance/quote"):
            return httpx.Response(401, json=fixture("yahoo_quote_401.json"))
        if path.endswith("/v7/finance/spark"):
            return httpx.Response(200, json=fixture("yahoo_spark.json"))
        if path.endswith("/klines"):
            return httpx.Response(200, json=fixture("binance_klines.json"))
        if request.url.host == "api.gold-api.com":
            return httpx.Response(500)
        return httpx.Response(200, json=fixture("binance_ticker.json"))

    return handler


async def test_refused_quotes_fall_back_to_spark_in_chunks_of_20() -> None:
    calls: list[str] = []
    feeds, net = make_feeds(refused_quote(calls))
    changed = feeds.set_bist_codes([f"C{i:03d}" for i in range(25)])
    assert changed and not feeds.set_bist_codes([f"C{i:03d}" for i in range(25)])
    quotes = await feeds.bist()
    assert calls.count("/v7/finance/spark") == 2  # 27 symbols (25 shares + 2 indices) in chunks of 20
    assert "THYAO.IS" in quotes  # whatever the spark answered is used
    await net.aclose()


async def test_doviz_keeps_the_rates_when_gold_fails() -> None:
    calls: list[str] = []
    feeds, net = make_feeds(refused_quote(calls))
    quotes = await feeds.doviz()
    assert "TRY=X" in quotes and "ONS" not in quotes and "ALTIN" not in quotes
    await net.aclose()


async def test_us_extras_are_bounded_and_asked_for() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/v7/finance/quote"):
            seen.append(request.url.params["symbols"])
            return httpx.Response(200, json=fixture("yahoo_quote.json"))
        return httpx.Response(200, text="crumb1") if request.url.path.endswith("getcrumb") else httpx.Response(404)

    feeds, net = make_feeds(handler)
    assert feeds.add_us(["ZED"]) and not feeds.add_us(["ZED"])
    feeds.add_us([f"X{i}" for i in range(120)])
    await feeds.abd()
    asked = seen[-1].split(",")
    assert "ZED" not in asked and "X119" in asked and asked[0] == "^GSPC"
    assert await feeds.yahoo([]) == {}
    await net.aclose()


async def test_offline_feeds_answer_nothing() -> None:
    feeds = Feeds(None, now=lambda: NOW)
    assert not feeds.live
    assert await feeds.bist() == {} and await feeds.abd() == {}
    assert await feeds.kripto() == {} and await feeds.doviz() == {}
    btc = find("kripto", "BTC")
    assert btc is not None
    assert (await load_chart(None, btc, "1g")).points == ()


def test_age_limits_follow_the_market_state() -> None:
    saturday = datetime(2026, 12, 12, 12, 0, tzinfo=UTC)
    assert bist_max_age(NOW) == 30 and bist_max_age(saturday) == 900
    assert us_max_age(NOW) == 60 and us_max_age(saturday) == 300
    assert us_max_age(datetime(2026, 12, 11, 15, 0, tzinfo=UTC)) == 15
    assert fx_max_age(NOW) == 15 and fx_max_age(saturday) == 300
    assert crypto_max_age(saturday) == 5


def test_scaled_divides_every_level() -> None:
    series = Series((Point(NOW, Decimal(311)),), Decimal("31.1"))
    out = scaled(series, Decimal("3.11"))
    assert out.points[0].v == Decimal(100) and out.prev_close == Decimal(10)
    assert scaled(series, None) is series
    assert scaled(Series(()), Decimal(2)).prev_close is None


def test_anchored_ends_on_the_headline_price() -> None:
    series = Series((Point(NOW, Decimal(100)), Point(NOW, Decimal(99))), Decimal(98))
    out = anchored(series, Decimal("100.98"))
    assert [p.v for p in out.points] == [Decimal("102.0"), Decimal("100.98")]
    assert out.prev_close == Decimal("99.96")


def test_anchored_leaves_the_line_alone_when_it_cannot_be_honest() -> None:
    series = Series((Point(NOW, Decimal(100)),), None)
    assert anchored(series, None) is series
    assert anchored(Series(()), Decimal(5)) == Series(())
    assert anchored(series, Decimal(110)) is series  # a 10 % gap is a different market, not a small drift
    assert anchored(Series((Point(NOW, Decimal(0)),)), Decimal(5)).points[0].v == Decimal(0)


async def test_sparks_survive_provider_failures() -> None:
    def down(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/klines"):
            raise httpx.ConnectError("down", request=request)
        return httpx.Response(200, json={"unexpected": True})

    net = Net(httpx.AsyncClient(transport=httpx.MockTransport(down)), now=lambda: NOW)
    cache: TtlCache[tuple[Decimal, ...]] = TtlCache(now=lambda: NOW)
    sparks = Sparks(net, cache)
    btc, gram = find("kripto", "BTC"), find("doviz", "ALTIN")
    assert btc is not None and gram is not None
    items = [btc, gram, us_stock("AAPL", "Apple")]
    out = await sparks.get(items, wait_s=2)
    assert out == {"kripto:BTC": [], "doviz:ALTIN": [], "abd:AAPL": []}
    assert cache.last("abd:AAPL") is None  # a failure is not cached as "no line"
    await sparks.aclose()
    await net.aclose()


async def test_sparks_scale_gold_and_cache_lines() -> None:
    calls: list[str] = []
    net = Net(httpx.AsyncClient(transport=httpx.MockTransport(refused_quote(calls))), now=lambda: NOW)
    sparks = Sparks(net, TtlCache(now=lambda: NOW))
    gram = find("doviz", "ALTIN")
    assert gram is not None
    first = await sparks.get([gram, us_stock("THYAO", "x"), us_stock("ZZZ", "z")], wait_s=2)
    klines = fixture("binance_klines.json")
    assert isinstance(klines, list)
    assert first["doviz:ALTIN"][-1] == pytest.approx(float(Decimal(klines[-1][4]) / Decimal("31.1034768")))
    assert first["abd:ZZZ"] == []
    again = await sparks.get([gram], wait_s=2)
    assert again == {"doviz:ALTIN": first["doviz:ALTIN"]}
    assert calls.count("/api/v3/klines") == 1
    await net.aclose()
