"""The opinion parsers on small synthetic pages shaped like the real ones (fictional houses, codes and numbers)."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from kaptan.markets.net import ProviderError
from kaptan.opinions import hedeffiyat as hf
from kaptan.opinions import isyatirim_takip as isy
from kaptan.opinions import yahoo_consensus as y
from kaptan.opinions.models import label, money

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "opinions"
TODAY = date(2026, 12, 12)


def text(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def js(name: str) -> Any:
    return json.loads(text(name))


def test_money_reads_both_page_formats_and_refuses_junk() -> None:
    assert money("31,26") == Decimal("31.26")
    assert money("1.204,50 ₺") == Decimal("1204.50")
    assert money("585.00 ₺") == Decimal("585.00")
    assert money(42) == Decimal(42) and money(0.0) is None and money(-3) is None
    for junk in ("", "-", None, True, "abc", float("nan")):
        assert money(junk) is None
    assert label("  Endeks   Üstü​ Get. ") == "Endeks Üstü Get."


def test_isyatirim_takip_rows_with_their_earlier_state() -> None:
    rows = {r.code: r for r in isy.parse_takip(text("isy_takip.html"))}
    assert set(rows) == {"KRGCL", "ORNEK", "TMSLJ", "ORNCM", "KRGBN", "DMOEN"}
    raised = rows["KRGCL"]
    assert (raised.rating_raw, raised.target, raised.opinion_date) == ("AL", Decimal("45.00"), date(2026, 12, 2))
    assert (raised.prior_rating_raw, raised.prior_target) == ("TUT", Decimal("38.00"))
    assert raised.ref_price == Decimal("33.48") and raised.institution == "İş Yatırım"
    assert raised.url.endswith("sirket-karti.aspx?hisse=KRGCL") and raised.segment == "bist"
    assert (rows["ORNEK"].prior_rating_raw, rows["ORNEK"].prior_target) == (None, None)  # unchanged for 3 months
    assert rows["KRGBN"].rating_raw == "Ö.Y." and rows["KRGBN"].target is None
    assert rows["DMOEN"].opinion_date == date(2003, 12, 31)


def test_isyatirim_skips_broken_rows() -> None:
    page = text("isy_takip.html").replace("02.12.2026", "yok").replace(">TMSLJ<", ">x<")
    codes = {r.code for r in isy.parse_takip(page)}
    assert "KRGCL" not in codes and "TMSLJ" not in codes
    assert isy.parse_takip("<html></html>") == []
    assert isy.sector_params("00") is None and isy.sector_params("0001") == {"sektor": "0001"}


def test_hedeffiyat_home_directory_and_newest_entries() -> None:
    home = text("hf_home.html")
    paths = hf.directory(home)
    assert paths["KRGCL"] == "/senet/krgcl-koru-celik-a.s.-77"
    assert paths["ORNEK"].startswith("/senet/ornek-") and paths["TMSLJ"].startswith("/senet/tmslj-")
    assert hf.recent_entries(home) == {"KRGCL": 9002, "TMSLJ": 9003}


def test_hedeffiyat_share_page_cards_with_history() -> None:
    rows = hf.parse_share(text("hf_share.html"), "KRGCL")
    assert [r.institution for r in rows] == ["Toros Menkul", "Doğu Yatırım", "Toros Menkul", "Kuzey Menkul"]
    newest = rows[0]
    assert (newest.rating_raw, newest.target, newest.opinion_date) == ("Al", Decimal("48.00"), date(2026, 12, 7))
    assert (newest.prior_rating_raw, newest.prior_target) == ("Tut", Decimal("44.00"))  # the house's older card
    assert newest.url == "https://www.hedeffiyat.com.tr/hedef-fiyat/krgcl-koru-celik-a.s.-77-hedef-fiyat-9002"
    dogu = rows[1]
    assert (dogu.prior_rating_raw, dogu.prior_target) == ("Endekse Paralel Getiri", None)  # from its title
    assert rows[3].prior_rating_raw is None
    assert hf.parse_share(text("hf_share.html"), "ORNEK") == []


def test_hedeffiyat_title_target_and_dates() -> None:
    assert hf._title_prior("X için hedef fiyatını 450 TL'den 400 TL'ye düşürdü") == (None, Decimal(400 + 50))
    assert hf._title_prior("tavsiyesini 'TUT'tan 'AL'a yükseltti") == ("TUT", None)
    assert hf.long_day("Perşembe, 10 Aralık 2026") == date(2026, 12, 10)
    assert hf.long_day("Cuma, 31 Şubat 2026") is None
    assert hf.long_day("Cuma, 3 Brumaire 2026") is None and hf.long_day("") is None


def test_hedeffiyat_consensus_block() -> None:
    c = hf.parse_consensus(text("hf_share.html"), "KRGCL", "https://www.hedeffiyat.com.tr/senet/x", TODAY)
    assert c is not None
    assert (c.n_opinions, c.positive, c.neutral, c.negative) == (4, 3, 1, 0)
    assert (c.target_low, c.target_mean, c.target_high) == (Decimal("40.00"), Decimal("45.13"), Decimal("48.00"))
    assert c.target_median is None and c.source == "hedeffiyat" and c.currency == "TRY"
    assert hf.parse_consensus("<html>nothing</html>", "KRGCL", "u", TODAY) is None


def test_yahoo_consensus_counts_and_targets() -> None:
    us = y.parse_consensus(js("y_summary_us.json"), "abd", "KRGUS", TODAY)
    assert us is not None
    assert (us.n_opinions, us.positive, us.neutral, us.negative) == (11, 7, 3, 1)
    assert (us.target_low, us.target_median, us.target_high) == (Decimal("40.0"), Decimal("54.0"), Decimal("60.0"))
    assert us.price_at_fetch == Decimal("48.5") and us.currency == "USD"
    assert us.url == "https://finance.yahoo.com/quote/KRGUS/analysis/"
    bist = y.parse_consensus(js("y_summary_bist.json"), "bist", "KRGCL", TODAY)
    assert bist is not None and bist.currency == "TRY" and bist.url.endswith("/KRGCL.IS/analysis/")
    assert y.parse_consensus(js("y_summary_empty.json"), "abd", "KRGUS", TODAY) is None
    assert y.parse_consensus({"quoteSummary": {"result": []}}, "abd", "KRGUS", TODAY) is None
    with pytest.raises(ProviderError):
        y.parse_consensus({"nope": 1}, "abd", "KRGUS", TODAY)


def test_yahoo_history_keeps_two_years_once_per_house_and_day() -> None:
    rows = y.parse_history(js("y_summary_us.json"), "KRGUS", TODAY)
    houses = [r.institution for r in rows]
    assert houses.count("Koru Capital") == 1 and "Eski Capital" not in houses and "" not in houses
    koru = rows[0]
    assert (koru.rating_raw, koru.prior_rating_raw, koru.target, koru.prior_target, koru.hint) == (
        "Buy", "Hold", Decimal("60.0"), Decimal("50.0"), "up",
    )  # fmt: skip
    assert koru.opinion_date == date(2026, 12, 10) and koru.ref_price == Decimal("48.5")
    init = next(r for r in rows if r.institution == "Kuzey Partners")
    assert init.prior_rating_raw is None and init.prior_target is None and init.hint == "init"
    assert y.parse_history({"quoteSummary": {"result": None}}, "KRGUS", TODAY) == []


def test_daily_closes_and_the_close_of_a_day() -> None:
    closes = y.parse_daily_closes(js("y_spark_daily.json"))
    assert set(closes) == {"KRGUS"}
    days = closes["KRGUS"]
    assert y.close_on(days, date(2026, 12, 10)) == Decimal("50.0")
    assert y.close_on(days, date(2026, 11, 20)) == Decimal("46.0")  # no close that day: the one before
    assert y.close_on(days, date(2026, 10, 1)) is None
    with pytest.raises(ProviderError):
        y.parse_daily_closes([])
    assert y.symbol_of("bist", "KRGCL") == "KRGCL.IS" and y.symbol_of("abd", "BRK-B") == "BRK-B"
