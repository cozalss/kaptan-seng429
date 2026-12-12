"""Provider answers → quotes, lines and search hits, on responses recorded 2026-12-12 (tests/fixtures/markets)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from kaptan.markets.binance import parse_klines, parse_tickers
from kaptan.markets.net import ProviderError
from kaptan.markets.yahoo_chart import parse_chart
from kaptan.markets.yahoo_quote import parse_quotes
from kaptan.markets.yahoo_search import parse_search
from kaptan.markets.yahoo_spark import parse_spark

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "markets"


def load(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def test_v7_quote_keyed_by_symbol() -> None:
    quotes = parse_quotes(load("yahoo_quote.json"))
    assert set(quotes) == {"THYAO.IS", "XU100.IS", "AAPL", "BRK-B", "^GSPC", "TRY=X", "GC=F"}
    thy = quotes["THYAO.IS"]
    assert thy.price == Decimal("334.0")
    assert thy.currency == "TRY"
    assert thy.as_of == datetime.fromtimestamp(1797001798, UTC)
    assert thy.market_cap == Decimal(458342662144)
    assert thy.name is not None and thy.name.startswith("T")
    assert thy.prev_close is not None and thy.day_high is not None and thy.year_low is not None
    aapl = quotes["AAPL"]
    assert aapl.change == Decimal("-2.7799988")
    assert aapl.change_pct == Decimal("-0.81422216")
    assert quotes["^GSPC"].market_cap is None


@pytest.mark.parametrize("payload", [None, [], {"x": 1}, {"quoteResponse": None}])
def test_v7_quote_refuses_an_unexpected_answer(payload: Any) -> None:
    with pytest.raises(ProviderError):
        parse_quotes(payload)


def test_v7_quote_skips_rows_without_symbol() -> None:
    payload = {"quoteResponse": {"result": [{"regularMarketPrice": 1}, "x", {"symbol": "A", "regularMarketPrice": 2}]}}
    assert list(parse_quotes(payload)) == ["A"]
    assert parse_quotes({"quoteResponse": {"result": None}}) == {}


def test_spark_is_unordered_and_keyed_by_symbol() -> None:
    lines = parse_spark(load("yahoo_spark.json"))
    assert list(lines) == ["THYAO.IS", "TRY=X", "AAPL"]  # not the request order (THYAO.IS, AAPL, TRY=X)
    thy = lines["THYAO.IS"]
    assert thy.quote.price == Decimal("334.0")
    assert thy.quote.prev_close == Decimal("314.0")
    assert thy.quote.change == Decimal("20.0")
    assert thy.quote.change_pct == Decimal("6.369")
    assert len(thy.closes) == 12
    assert all(isinstance(c, Decimal) for c in thy.closes)


def test_spark_without_change_percent_computes_it() -> None:
    payload = {
        "spark": {
            "result": [
                {
                    "symbol": "X",
                    "response": [
                        {"meta": {"regularMarketPrice": 110, "previousClose": 100}, "timestamp": [1, 2],
                         "indicators": {"quote": [{"close": [None, 110]}]}}
                    ],
                },
                {"symbol": "EMPTY", "response": []},
                {"response": [{}]},
            ]
        }
    }  # fmt: skip
    lines = parse_spark(payload)
    assert set(lines) == {"X"}
    assert lines["X"].quote.change_pct == Decimal("10.0000")
    assert lines["X"].closes == (Decimal(110),)


@pytest.mark.parametrize("payload", [None, {"spark": None}, [], {"x": 1}])
def test_spark_refuses_an_unexpected_answer(payload: Any) -> None:
    with pytest.raises(ProviderError):
        parse_spark(payload)


def test_chart_points_skip_null_closes() -> None:
    series = parse_chart(load("yahoo_chart_1d.json"))
    assert series.prev_close == Decimal("314.0")
    assert len(series.points) >= 10
    assert all(p.t.tzinfo is not None for p in series.points)
    assert [p.t for p in series.points] == sorted(p.t for p in series.points)
    month = parse_chart(load("yahoo_chart_1mo.json"))
    assert len(month.points) >= 15 and month.prev_close is not None


def test_chart_not_found_is_empty() -> None:
    assert parse_chart(None).points == ()
    assert parse_chart({"chart": {"result": None, "error": {"code": "Not Found"}}}).points == ()
    with pytest.raises(ProviderError):
        parse_chart({"nope": 1})


def test_search_keeps_us_equities_and_drops_futures() -> None:
    hits = parse_search(load("yahoo_search.json"))
    assert hits[0].code == "AAPL" and hits[0].segment == "abd" and hits[0].exchange_tr == "Nasdaq"
    assert all(h.segment in ("abd", "bist", "endeks") for h in hits)
    assert not any(h.code.endswith("=F") for h in hits)


def test_search_maps_bist_and_indices() -> None:
    payload = {
        "quotes": [
            {"symbol": "THYAO.IS", "exchange": "IST", "quoteType": "EQUITY", "longname": "Türk Hava Yolları"},
            {"symbol": "^GSPC", "exchange": "SNP", "quoteType": "INDEX", "shortname": "S&P 500"},
            {"symbol": "^VIX", "exchange": "CXI", "quoteType": "INDEX", "shortname": "VIX"},
            {"symbol": "SPY", "exchange": "PCX", "quoteType": "ETF"},
            {"symbol": "TOOLONGSYMBOL", "exchange": "NMS", "quoteType": "EQUITY"},
            {"symbol": "SAP.DE", "exchange": "GER", "quoteType": "EQUITY"},
            {"symbol": "VFIAX", "exchange": "NAS", "quoteType": "MUTUALFUND"},
        ]
    }
    hits = parse_search(payload)
    assert [(h.segment, h.code, h.exchange_tr) for h in hits] == [
        ("bist", "THYAO", "Borsa İstanbul"),
        ("endeks", "SPX", "Endeks"),
        ("abd", "SPY", "NYSE Arca"),
    ]
    assert hits[2].name == "SPY"
    assert parse_search(None) == [] and parse_search({"quotes": None}) == []


def test_binance_tickers() -> None:
    quotes = parse_tickers(load("binance_ticker.json"))
    assert set(quotes) == {"BTCUSDT", "ETHUSDT"}
    btc = quotes["BTCUSDT"]
    assert btc.price is not None and btc.price > 0
    assert btc.change_pct is not None and btc.turnover is not None and btc.prev_close is not None
    assert btc.as_of is not None and btc.as_of.tzinfo is not None


@pytest.mark.parametrize("payload", [None, {"code": -1121, "msg": "Invalid symbol."}, "x"])
def test_binance_tickers_refuse_an_error(payload: Any) -> None:
    with pytest.raises(ProviderError):
        parse_tickers(payload)


def test_binance_klines() -> None:
    series = parse_klines(load("binance_klines.json"))
    assert len(series.points) == 5
    raw = load("binance_klines.json")
    assert series.prev_close == Decimal(raw[0][1])
    assert series.points[-1].v == Decimal(raw[-1][4])
    assert series.points[0].t == datetime.fromtimestamp(raw[0][0] / 1000, UTC)
    assert parse_klines([["bad"], [1, "1", "1", "1"]]).points == ()
    with pytest.raises(ProviderError):
        parse_klines({"code": -1})
