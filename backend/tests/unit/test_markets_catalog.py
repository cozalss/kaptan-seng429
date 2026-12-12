"""The markets catalog: codes fit the contract, nothing is listed twice, every feed knows its members."""

from __future__ import annotations

from kaptan.markets.catalog import (
    CATALOG,
    CRYPTO,
    FX,
    OVERVIEW_KEYS,
    US_STOCKS,
    bist_share,
    feed_members,
    find,
    symbols,
    us_stock,
)
from kaptan.markets.lookup import ranked_hits
from kaptan.markets.models import CODE_RE, SearchHit


def test_codes_fit_the_contract_and_are_unique() -> None:
    keys = [i.key for i in CATALOG]
    assert len(keys) == len(set(keys))
    assert all(CODE_RE.fullmatch(i.code) for i in CATALOG)


def test_curated_sizes() -> None:
    assert 45 <= len(US_STOCKS) <= 55
    assert len(CRYPTO) == 30
    assert [i.code for i in FX] == ["USDTRY", "EURTRY", "GBPTRY", "ALTIN", "ONS"]


def test_overview_entries_exist() -> None:
    assert [find(*k.split(":")) is not None for k in OVERVIEW_KEYS] == [True] * 6


def test_feed_members_put_indices_first() -> None:
    bist = feed_members("bist")
    assert [i.code for i in bist] == ["XU100", "XU030"]
    abd = feed_members("abd")
    assert [i.code for i in abd[:3]] == ["SPX", "NDX", "DJI"]
    assert abd[3].code == "AAPL"
    assert all(i.feed == "kripto" for i in feed_members("kripto"))


def test_instruments_built_on_the_fly() -> None:
    share = bist_share("KRGCL", "Koru Çelik")
    assert (share.symbol, share.segment, share.is_bist_share, share.key) == ("KRGCL.IS", "bist", True, "bist:KRGCL")
    stock = us_stock("BRK-B", "Berkshire")
    assert (stock.symbol, stock.feed, stock.session, stock.is_bist_share) == ("BRK-B", "abd", "us", False)


def test_find_and_symbols() -> None:
    btc = find("kripto", "BTC")
    assert btc is not None and btc.symbol == "BTCUSDT" and btc.currency == "USD"
    assert find("bist", "THYAO") is None
    gram = find("doviz", "ALTIN")
    assert gram is not None and gram.chart_symbol == "PAXGTRY" and gram.chart_divisor is not None
    assert symbols([btc, btc, gram]) == ["BTCUSDT", "ALTIN"]


def test_ranked_hits_mix_shares_and_catalog_by_match_quality() -> None:
    shares = [SearchHit("bist", "ALTNY", "ALTINAY SAVUNMA", "Borsa İstanbul"), SearchHit("bist", "XX", "Yok", "x")]
    hits = [(h.segment, h.code) for h in ranked_hits("altın", shares)]
    assert hits[:2] == [("doviz", "ALTIN"), ("bist", "ALTNY")]  # the code itself matches first
    assert ("bist", "XX") not in hits
    assert [h.code for h in ranked_hits("bitcoin", [])][:2] == ["BTC", "BCH"]  # an exact name wins a tie
    tie = [SearchHit("bist", "APPLX", "Apple Gıda", "Borsa İstanbul")]
    assert [h.segment for h in ranked_hits("apple", tie)][:2] == ["bist", "abd"]
    assert ranked_hits("   ", shares) == []
