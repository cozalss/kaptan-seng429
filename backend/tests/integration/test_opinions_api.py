"""GET /markets/opinions and /markets/opinions/{segment}/{code} on the fixture day's seeded rows (fictional houses,
tests/harness/opinion_seed.py). Database only: nothing is fetched on a page view."""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from kaptan.domain.schemas.opinions import OpinionsFeed, StockOpinions
from tests.conftest import bearer, login
from tests.contract.harness import assert_matches

pytestmark = pytest.mark.integration

API = "/api/v1/markets/opinions"


@pytest.fixture
async def h(client: httpx.AsyncClient) -> dict[str, str]:
    return bearer((await login(client))["access_token"])


async def get(client: httpx.AsyncClient, path: str, h: dict[str, str], **params: Any) -> httpx.Response:
    return await client.get(f"{API}{path}", params=params, headers=h)


async def test_both_endpoints_need_a_session(client: httpx.AsyncClient) -> None:
    assert (await client.get(API)).status_code == 401
    assert (await client.get(f"{API}/bist/KRGCL")).status_code == 401


async def test_feed_is_newest_first_and_hides_nothing_it_should_show(
    client: httpx.AsyncClient, h: dict[str, str]
) -> None:
    res = await get(client, "", h)
    assert res.status_code == 200, res.text
    doc = OpinionsFeed.model_validate(res.json())
    assert doc.updated_at is not None and res.json()["updated_at"].endswith("Z")
    dates = [o.date for o in doc.items]
    assert dates == sorted(dates, reverse=True) and all(o.segment == "bist" for o in doc.items)
    assert [(o.code, o.source) for o in doc.items[:2]] == [("ORNEK", "hedeffiyat"), ("KRGCL", "hedeffiyat")]
    raised = next(o for o in doc.items if o.source == "isyatirim" and o.code == "KRGCL")
    assert raised.name == "KORU ÇELİK A.Ş." and raised.rating == "olumlu" and raised.change == "up"
    assert (raised.prior_rating_raw, raised.prior_target, raised.target) == ("TUT", 38.0, 45.0)
    assert raised.summary_tr.startswith("İş Yatırım görüşünü yükseltti: “TUT” → “AL”; hedef fiyat 38,00 ₺ → 45,00 ₺.")
    assert not raised.old and raised.currency == "TRY"
    old = next(o for o in doc.items if o.code == "ORNCM")
    assert old.old and old.change is None
    review = next(o for o in doc.items if o.code == "DMOEN")
    assert review.rating == "gorus_yok" and review.target is None and review.old


async def test_feed_filters_and_limits(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    up = OpinionsFeed.model_validate((await get(client, "", h, market="bist", change="up")).json())
    assert {(o.code, o.source) for o in up.items} == {("KRGCL", "isyatirim"), ("KRGCL", "hedeffiyat")}
    down = OpinionsFeed.model_validate((await get(client, "", h, change="down")).json())
    assert [o.code for o in down.items] == ["TMSLJ"]
    one = OpinionsFeed.model_validate((await get(client, "", h, limit=1)).json())
    assert len(one.items) == 1
    us = OpinionsFeed.model_validate((await get(client, "", h, market="abd")).json())
    assert [o.institution for o in us.items] == ["Koru Capital", "Toros Securities", "Kuzey Partners"]
    assert us.items[0].currency == "USD" and us.items[0].price_on_date == 50.0 and us.items[0].name == "KRGUS"
    assert [o.change for o in us.items] == ["up", "down", "init"]
    for bad in ({"market": "kripto"}, {"change": "sideways"}, {"limit": 0}, {"limit": 201}, {"limit": "x"}):
        res = await get(client, "", h, **bad)
        assert res.status_code == 422 and res.json()["code"] == "validation", bad


async def test_one_share(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/bist/KRGCL", h)
    assert res.status_code == 200, res.text
    doc = StockOpinions.model_validate(res.json())
    assert (doc.code, doc.name, doc.currency) == ("KRGCL", "KORU ÇELİK A.Ş.", "TRY")
    assert doc.price == 33.48
    assert [c.source for c in doc.consensus] == ["hedeffiyat", "yahoo"]
    yahoo = doc.consensus[1]
    assert (yahoo.count, yahoo.positive, yahoo.neutral, yahoo.negative) == (5, 4, 1, 0)
    assert (yahoo.target_low, yahoo.target_mid, yahoo.target_high) == (40.0, 45.0, 48.0)
    assert doc.consensus[0].target_mid == 45.13  # hedeffiyat's average
    assert [o.source for o in doc.opinions] == ["hedeffiyat", "isyatirim"]
    us = StockOpinions.model_validate((await get(client, "/abd/KRGUS", h)).json())
    assert us.price == 48.5 and us.currency == "USD" and len(us.opinions) == 3 and len(us.consensus) == 1


async def test_nobody_covers_it_and_bad_input(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    empty = await get(client, "/bist/KRGTK", h)
    assert empty.status_code == 200
    assert empty.json() | {"name": None, "price": None} == {
        "code": "KRGTK", "name": None, "price": None, "currency": "TRY", "consensus": [], "opinions": [],
    }  # fmt: skip
    nothing = StockOpinions.model_validate((await get(client, "/abd/ZZTOP", h)).json())
    assert nothing.name == "ZZTOP" and nothing.price is None and nothing.opinions == []
    for path in ("/bist/ornek", "/bist/BRK-B", "/bist/ABCDEFG", "/kripto/BTC", "/abd/WAYTOOLONGCODE"):
        res = await get(client, path, h)
        assert res.status_code == 422 and res.json()["code"] == "validation", path


async def test_answers_match_the_panel_schema(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    """The zod schemas of src/lib/domain/opinions.ts decide (tests/contract/schemas, export_schemas.mjs)."""
    for params in ({}, {"market": "abd"}, {"change": "up"}, {"change": "down", "limit": 3}):
        res = await get(client, "", h, **params)
        assert res.status_code == 200, res.text
        assert_matches("OpinionsFeed", res.json())
    for path in ("/bist/KRGCL", "/bist/ORNEK", "/abd/KRGUS", "/bist/KRGTK", "/abd/ZZTOP"):
        res = await get(client, path, h)
        assert res.status_code == 200, res.text
        assert_matches("StockOpinions", res.json())
