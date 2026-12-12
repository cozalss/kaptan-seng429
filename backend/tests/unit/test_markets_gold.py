"""Gram altın = XAU spot × USD/TRY ÷ 31.1034768, with the day change carried from gold futures and the dollar."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest

from kaptan.markets.gold import TROY_OUNCE_G, gold_quotes, gram_gold, parse_xau
from kaptan.markets.models import Quote

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "markets"
T0 = datetime(2026, 12, 12, 8, 26, 56, tzinfo=UTC)
T_FX = datetime(2026, 12, 11, 21, 59, tzinfo=UTC)


def test_troy_ounce_is_exact() -> None:
    assert Decimal("31.1034768") == TROY_OUNCE_G


def test_gram_gold_from_research_numbers() -> None:
    # research-data.md §4: 3731.42 × 51.152 ÷ 31.1035 ≈ 6136.6
    assert gram_gold(Decimal("3731.42"), Decimal("51.152")) == Decimal("6136.60")


def test_parse_recorded_xau() -> None:
    payload = json.loads((FIXTURES / "gold_xau.json").read_text(encoding="utf-8"))
    q = parse_xau(payload)
    assert q is not None
    assert q.symbol == "XAU"
    assert q.price == Decimal("3731.419922")
    assert q.as_of == T0
    assert q.currency == "USD"


@pytest.mark.parametrize("payload", [None, [], {"price": "x"}, {"price": None}, {"price": -1}, {"price": 0}])
def test_parse_xau_refuses_garbage(payload: object) -> None:
    assert parse_xau(payload) is None


def test_parse_xau_without_time_has_no_as_of() -> None:
    q = parse_xau({"price": 3700.5, "updatedAt": "yesterday"})
    assert q is not None
    assert q.as_of is None


def _xau(price: str = "3731.42") -> Quote:
    return Quote("XAU", Decimal(price), as_of=T0, currency="USD")


def _usd(price: str = "51.152", prev: str | None = "51.1353") -> Quote:
    return Quote("TRY=X", Decimal(price), prev_close=None if prev is None else Decimal(prev), as_of=T_FX)


def _futures(pct: str | None = "1.00") -> Quote:
    return Quote("GC=F", Decimal("3743.7"), change_pct=None if pct is None else Decimal(pct))


def test_gold_quotes_carry_the_change_of_futures_and_dollar() -> None:
    out = gold_quotes(_xau(), _usd(), _futures("1.00"))
    ons, gram = out["ONS"], out["ALTIN"]
    assert ons.price == Decimal("3731.42")
    assert ons.change_pct == Decimal("1.0000")
    prev_ons = Decimal("3731.42") / Decimal("1.01")
    assert ons.change == (Decimal("3731.42") - prev_ons).quantize(Decimal("0.0001"))
    assert gram.price == Decimal("6136.60")
    prev_gram = prev_ons * Decimal("51.1353") / TROY_OUNCE_G
    expected_pct = ((Decimal("3731.42") * Decimal("51.152") / TROY_OUNCE_G) / prev_gram - 1) * 100
    assert gram.change_pct is not None
    assert abs(gram.change_pct - expected_pct) < Decimal("0.01")
    assert gram.as_of == T_FX  # the older of the two inputs
    assert gram.currency == "TRY"
    assert ons.as_of == T0


def test_gold_quotes_without_futures_have_no_change() -> None:
    out = gold_quotes(_xau(), _usd(), None)
    assert out["ONS"].change is None and out["ONS"].change_pct is None
    assert out["ALTIN"].price == Decimal("6136.60")
    assert out["ALTIN"].change_pct is None


def test_gold_quotes_without_dollar_have_only_the_ounce() -> None:
    out = gold_quotes(_xau(), None, _futures())
    assert set(out) == {"ONS"}
    out = gold_quotes(_xau(), Quote("TRY=X", None), _futures())
    assert set(out) == {"ONS"}


def test_gold_quotes_without_previous_dollar_close() -> None:
    gram = gold_quotes(_xau(), _usd(prev=None), _futures())["ALTIN"]
    assert gram.change is None


def test_gold_quotes_without_spot_are_empty() -> None:
    assert gold_quotes(None, _usd(), _futures()) == {}
    assert gold_quotes(Quote("XAU", None), _usd(), _futures()) == {}
