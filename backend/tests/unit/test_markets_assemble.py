"""MarketQuote documents and the heatmap from quotes and database facts (pure)."""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

from kaptan.domain.schemas.markets import MarketQuote
from kaptan.markets.assemble import heatmap_sectors, market_quote
from kaptan.markets.bist import Marks, Share, badge_list, event_of
from kaptan.markets.catalog import bist_share, find, us_stock
from kaptan.markets.models import Quote

NOW = datetime(2026, 12, 11, 11, 0, tzinfo=UTC)  # Friday 14:00 Istanbul: BIST open, US pre-market
MARKS = Marks(frozenset({"KRGCL"}), {"KRGCL": 2}, frozenset({"KRGCL"}))


def test_bist_share_with_database_facts() -> None:
    share = Share("KRGCL", "Koru Çelik", "Metal", Decimal("1000000"))
    q = Quote("KRGCL.IS", Decimal("10.5"), change_pct=Decimal("1.2"), volume=Decimal(1000), as_of=NOW)
    doc = market_quote(
        bist_share("KRGCL", "x"),
        q,
        now=NOW,
        watched=True,
        share=share,
        badges=badge_list(["vbts_brut_takas"]),
        marks=MARKS,
    )
    assert doc["name"] == "Koru Çelik"
    assert doc["turnover"] == 10500.0
    assert doc["market_cap"] == 1000000.0
    assert doc["market_state"] == "open"
    assert doc["sector"] == "Metal"
    assert doc["badges"] == [{"kind": "brut_takas", "label_tr": "Brüt takas"}]
    assert doc["kaptan"] == {"pending_proposal": True, "kap_today": 2, "held": True}
    MarketQuote.model_validate(doc)


def test_without_a_quote_every_number_is_null() -> None:
    doc = market_quote(bist_share("KRGCL", "Koru"), None, now=NOW, watched=False, marks=MARKS)
    assert doc["price"] is None and doc["as_of"] is None and doc["turnover"] is None
    assert doc["name"] == "Koru"
    assert doc["kaptan"] == {"pending_proposal": True, "kap_today": 2, "held": True}
    MarketQuote.model_validate(doc)


def test_catalog_entries_have_no_kaptan_marks() -> None:
    btc = find("kripto", "BTC")
    assert btc is not None
    q = Quote("BTCUSDT", Decimal(47000), turnover=Decimal(5), volume=Decimal(1))
    doc = market_quote(btc, q, now=NOW, watched=False, badges=[{"kind": "tedbir", "label_tr": "x"}], marks=MARKS)
    assert doc["kaptan"] is None and doc["badges"] == [] and doc["sector"] is None
    assert doc["turnover"] == 5.0 and doc["market_state"] == "always" and doc["name"] == "Bitcoin"
    index = find("endeks", "XU100")
    assert index is not None
    doc = market_quote(index, Quote("XU100.IS", Decimal(1), volume=Decimal(5)), now=NOW, watched=False)
    assert doc["turnover"] is None and doc["market_cap"] is None and doc["currency"] == "TRY"


def test_us_symbol_outside_the_catalog_takes_the_provider_name() -> None:
    q = Quote("ZZZ", Decimal(3), name="Zed Corp", market_cap=Decimal(9))
    doc = market_quote(us_stock("ZZZ", "ZZZ"), q, now=NOW, watched=False)
    assert doc["name"] == "Zed Corp" and doc["market_cap"] == 9.0 and doc["market_state"] == "pre"
    doc = market_quote(us_stock("ZZZ", "ZZZ"), None, now=NOW, watched=False)
    assert doc["name"] == "ZZZ"


def test_heatmap_groups_by_sector_biggest_first() -> None:
    shares = [
        Share("AAA", "A", "Banka", Decimal(100)),
        Share("BBB", "B", "Banka", Decimal(300)),
        Share("CCC", "C", None, None),
        Share("DDD", "D", None, None),
        Share("EEE", "E", "Enerji", Decimal(0)),
    ]
    quotes = {
        "AAA.IS": Quote("AAA.IS", Decimal(1), change_pct=Decimal("-1.5")),
        "CCC.IS": Quote("CCC.IS", Decimal(1), market_cap=Decimal(1000)),
    }
    sectors = heatmap_sectors(shares, quotes)
    assert [s["name"] for s in sectors] == ["Diğer", "Banka"]
    assert [i["code"] for i in sectors[1]["items"]] == ["BBB", "AAA"]
    assert sectors[1]["items"][1]["change_pct"] == -1.5
    assert sectors[1]["items"][0]["change_pct"] is None
    assert sectors[0]["items"] == [{"code": "CCC", "name": "C", "market_cap": 1000.0, "change_pct": None}]


def test_badges_and_events() -> None:
    assert [b["kind"] for b in badge_list(["vbts_kredili_islem", "trading_halt", "other"])] == [
        "durdurma",
        "kredili_yasak",
    ]
    assert badge_list(None) == []
    row = {"disclosure_index": 5, "published_at": NOW, "summary": " ", "subject": "Özel Durum", "event_type": "X"}
    assert event_of(row) == {"t": NOW, "disclosure_index": 5, "title": "Özel Durum", "event_type": None}
    row = {**row, "summary": "Pay alımı", "event_type": "E1"}
    assert event_of(row)["title"] == "Pay alımı" and event_of(row)["event_type"] == "E1"
