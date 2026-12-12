"""The /markets endpoints on the fixture day (Monday 11 January 2027, 13:40 Istanbul) with the harness's fake providers.

BIST is open, the US is in pre-market, FX trades and crypto never closes. Prices come from
tests/harness/outside.py (`FakeMarkets`): made up per symbol, so nothing leaves the machine.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from asgi_lifespan import LifespanManager

from kaptan.api.deps import settings_dep
from kaptan.db import DictConn
from kaptan.domain.schemas.markets import (
    MarketChart,
    MarketHeatmap,
    MarketList,
    MarketOverview,
    MarketQuote,
    MarketSearchResult,
    MarketSparklines,
    MarketWatchList,
)
from kaptan.markets import net as markets_net
from kaptan.settings import Settings
from tests.conftest import bearer, login
from tests.contract.harness import assert_matches
from tests.harness.app import create_test_app
from tests.harness.clock import FIXTURE_ANCHOR
from tests.harness.outside import FakeMarkets, install_markets

pytestmark = pytest.mark.integration

API = "/api/v1/markets"


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeMarkets:
    monkeypatch.setattr(markets_net, "fake_client", None)
    return install_markets(lambda: FIXTURE_ANCHOR)


@pytest.fixture
async def h(client: httpx.AsyncClient, fake: FakeMarkets) -> dict[str, str]:
    return bearer((await login(client))["access_token"])


@pytest.fixture
async def clean_watch(owner_pg: DictConn) -> AsyncIterator[None]:
    yield
    await owner_pg.execute("DELETE FROM core.market_watch")
    await owner_pg.execute("DELETE FROM core.watchlist WHERE ticker NOT IN ('ORNEK', 'KRGCL', 'ORNCM')")
    await owner_pg.commit()


async def get(client: httpx.AsyncClient, path: str, h: dict[str, str], **params: Any) -> httpx.Response:
    return await client.get(f"{API}{path}", params=params, headers=h)


async def test_every_markets_endpoint_needs_a_session(client: httpx.AsyncClient) -> None:
    for path in (
        "/overview",
        "/list?segment=bist",
        "/sparklines?ids=bist:ORNEK",
        "/quote/bist/ORNEK",
        "/chart/bist/ORNEK",
        "/heatmap",
        "/search?q=a",
    ):
        assert (await client.get(f"{API}{path}")).status_code == 401, path
    assert (await client.put(f"{API}/watch/abd/AAPL")).status_code == 401
    assert (await client.delete(f"{API}/watch/abd/AAPL")).status_code == 401


async def test_overview_is_the_header_strip(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/overview", h)
    assert res.status_code == 200, res.text
    doc = MarketOverview.model_validate(res.json())
    assert [(i.segment, i.code) for i in doc.items] == [
        ("endeks", "XU100"),
        ("endeks", "SPX"),
        ("endeks", "NDX"),
        ("kripto", "BTC"),
        ("doviz", "USDTRY"),
        ("doviz", "ALTIN"),
    ]
    by_code = {i.code: i for i in doc.items}
    assert by_code["XU100"].market_state == "open" and by_code["SPX"].market_state == "closed"
    assert by_code["BTC"].market_state == "always" and by_code["BTC"].currency == "USD"
    gram = by_code["ALTIN"]
    assert gram.price == pytest.approx(3731.42 * 51.15 / 31.1034768, abs=0.01)
    assert gram.change_pct is not None and gram.currency == "TRY"
    assert all(i.price is not None and i.as_of is not None for i in doc.items)
    assert res.json()["updated_at"].endswith("Z")


async def test_bist_list_has_indices_first_then_every_share(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/list", h, segment="bist")
    assert res.status_code == 200, res.text
    doc = MarketList.model_validate(res.json())
    assert not doc.stale
    assert [(i.segment, i.code) for i in doc.items[:2]] == [("endeks", "XU100"), ("endeks", "XU030")]
    shares = {i.code: i for i in doc.items[2:]}
    assert len(shares) == 30 and all(i.segment == "bist" for i in shares.values())
    korucelik = shares["KRGCL"]
    assert korucelik.name == "KORU ÇELİK A.Ş." and korucelik.sector == "Metal"
    assert korucelik.kaptan is not None and korucelik.kaptan.pending_proposal
    assert korucelik.watched and korucelik.market_state == "open" and korucelik.price is not None
    assert korucelik.turnover == pytest.approx(korucelik.volume * korucelik.price)  # type: ignore[operator]
    assert [b.kind for b in shares["TMSLJ"].badges] == ["brut_takas"]
    assert [b.kind for b in shares["FRZMB"].badges] == ["tedbir"]
    assert shares["KRGTK"].badges == []  # a team-insider row is not a market measure
    assert shares["ORNEK"].kaptan is not None and shares["ORNEK"].kaptan.kap_today > 0
    assert doc.items[0].kaptan is None and doc.items[0].badges == []


async def test_other_lists(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    abd = MarketList.model_validate((await get(client, "/list", h, segment="abd")).json())
    assert [i.code for i in abd.items[:3]] == ["SPX", "NDX", "DJI"]
    assert len(abd.items) > 50 and abd.items[3].market_state == "pre"
    kripto = MarketList.model_validate((await get(client, "/list", h, segment="kripto")).json())
    assert len(kripto.items) == 30 and kripto.items[0].name == "Bitcoin"
    assert kripto.items[0].turnover is not None
    doviz = MarketList.model_validate((await get(client, "/list", h, segment="doviz")).json())
    assert [i.code for i in doviz.items] == ["USDTRY", "EURTRY", "GBPTRY", "ALTIN", "ONS"]
    assert all(i.price is not None for i in doviz.items)
    for bad in ({"segment": "endeks"}, {"segment": "nope"}, {}):
        res = await get(client, "/list", h, **bad)
        assert res.status_code == 422 and res.json()["code"] == "validation"


async def test_watched_list_follows_the_company_watchlist(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    doc = MarketList.model_validate((await get(client, "/list", h, segment="izlediklerim")).json())
    assert [(i.segment, i.code) for i in doc.items] == [("bist", "ORNEK"), ("bist", "KRGCL"), ("bist", "ORNCM")]
    assert all(i.watched for i in doc.items)


async def test_sparklines(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/sparklines", h, ids="bist:ORNEK,abd:AAPL,kripto:BTC,doviz:ALTIN,kripto:NOPE")
    assert res.status_code == 200, res.text
    series = MarketSparklines.model_validate(res.json()).series
    assert len(series["bist:ORNEK"]) == 24 and len(series["abd:AAPL"]) == 24
    assert len(series["kripto:BTC"]) == 40
    assert series["doviz:ALTIN"] and max(series["doviz:ALTIN"]) < 100  # PAXGTRY ÷ 31.1 on made-up levels
    assert series["kripto:NOPE"] == []
    longest = ",".join(f"kripto:ABCDEFGH{i:02d}" for i in range(40))  # 40 ids of the longest shape
    res = await get(client, "/sparklines", h, ids=longest)
    assert res.status_code == 200 and len(res.json()["series"]) == 40
    too_many = ",".join(f"abd:A{i}" for i in range(41))
    for ids in (too_many, "bist:ornek", "x", " , "):
        res = await get(client, "/sparklines", h, ids=ids)
        assert res.status_code == 422 and res.json()["code"] == "validation", ids
    assert (await get(client, "/sparklines", h)).status_code == 422


async def test_quote_of_each_kind(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    for path, code in (
        ("/quote/bist/ORNEK", "ORNEK"),
        ("/quote/endeks/XU100", "XU100"),
        ("/quote/abd/AAPL", "AAPL"),
        ("/quote/kripto/BTC", "BTC"),
        ("/quote/doviz/ONS", "ONS"),
    ):
        res = await get(client, path, h)
        assert res.status_code == 200, (path, res.text)
        assert MarketQuote.model_validate(res.json()).code == code
    share = MarketQuote.model_validate((await get(client, "/quote/bist/ORNEK", h)).json())
    assert share.kaptan is not None and share.watched and share.sector == "Enerji"
    found = MarketQuote.model_validate((await get(client, "/quote/abd/KRGUS", h)).json())  # found by search
    assert found.price is not None and found.segment == "abd" and found.kaptan is None


async def test_quote_unknown_and_invalid(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    for path in ("/quote/abd/ZZTOP", "/quote/kripto/NOPE", "/quote/bist/ZZABC", "/quote/endeks/XU999"):
        res = await get(client, path, h)
        assert res.status_code == 404, path
        assert res.json() == {"detail": "Bu sembolü bulamadım.", "code": "not_found"}
    for path in ("/quote/bist/ornek", "/quote/nope/AAPL", "/quote/abd/WAYTOOLONGCODE"):
        res = await get(client, path, h)
        assert res.status_code == 422 and res.json()["code"] == "validation", path


async def test_charts(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/chart/bist/ORNEK", h, range="1h")
    assert res.status_code == 200, res.text
    doc = MarketChart.model_validate(res.json())
    assert doc.range == "1h" and doc.currency == "TRY" and len(doc.points) == 40 and doc.prev_close is not None
    assert doc.events and len(doc.events) <= 60
    assert [e.t for e in doc.events] == sorted(e.t for e in doc.events)
    assert doc.events[0].t >= doc.points[0].t
    btc = MarketChart.model_validate((await get(client, "/chart/kripto/BTC", h)).json())
    assert btc.range == "1g" and btc.currency == "USD" and btc.events == [] and btc.points
    gram = MarketChart.model_validate((await get(client, "/chart/doviz/ALTIN", h, range="5y")).json())
    assert gram.points and gram.points[-1].v < 100
    assert (await get(client, "/chart/abd/ZZTOP", h)).status_code == 404
    res = await get(client, "/chart/bist/ORNEK", h, range="2y")
    assert res.status_code == 422 and res.json()["code"] == "validation"


async def test_heatmap(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    res = await get(client, "/heatmap", h)
    assert res.status_code == 200, res.text
    doc = MarketHeatmap.model_validate(res.json())
    names = [s.name for s in doc.sectors]
    assert "Enerji" in names and len(names) == len(set(names))
    totals = [sum(i.market_cap for i in s.items) for s in doc.sectors]
    assert totals == sorted(totals, reverse=True)
    assert sum(len(s.items) for s in doc.sectors) == 30


async def test_search(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    async def hits(q: str) -> list[tuple[str, str]]:
        res = await get(client, "/search", h, q=q)
        assert res.status_code == 200, res.text
        return [(r.segment, r.code) for r in MarketSearchResult.model_validate(res.json()).results]

    assert (await hits("örnek"))[0][0] == "bist"
    assert ("kripto", "BTC") in await hits("bitcoin")
    assert ("doviz", "USDTRY") in await hits("dolar")
    koru = await hits("koru global")
    assert ("abd", "KRGUS") in koru and not any(code.endswith("=F") for _, code in koru)
    assert len(await hits("a")) <= 12
    for q in ("", "   ", "x" * 41):
        res = await get(client, "/search", h, q=q)
        assert res.status_code == 422 and res.json()["code"] == "validation", q


async def test_watch_add_and_remove(
    client: httpx.AsyncClient, h: dict[str, str], pg: DictConn, clean_watch: None
) -> None:
    res = await client.put(f"{API}/watch/bist/KRGTK", headers=h)
    assert res.status_code == 200, res.text
    assert {"segment": "bist", "code": "KRGTK"} in res.json()["items"]
    cur = await pg.execute("SELECT 1 FROM core.watchlist WHERE ticker = 'KRGTK'")
    assert await cur.fetchone() is not None
    res = await client.put(f"{API}/watch/abd/AAPL", headers=h)
    assert res.status_code == 200, res.text
    await client.put(f"{API}/watch/abd/AAPL", headers=h)  # twice: nothing changes
    await client.put(f"{API}/watch/kripto/BTC", headers=h)
    doc = MarketWatchList.model_validate((await client.put(f"{API}/watch/abd/KRGUS", headers=h)).json())
    keys = [(i.segment, i.code) for i in doc.items]
    assert keys[-3:] == [("abd", "AAPL"), ("kripto", "BTC"), ("abd", "KRGUS")]
    assert keys[:3] == [("bist", "ORNEK"), ("bist", "KRGCL"), ("bist", "ORNCM")]
    cur = await pg.execute("SELECT segment, code FROM core.market_watch ORDER BY added_at, code")
    assert {(r["segment"], r["code"]) for r in await cur.fetchall()} == {
        ("abd", "AAPL"),
        ("kripto", "BTC"),
        ("abd", "KRGUS"),
    }
    cur = await pg.execute("SELECT count(*) AS n FROM audit.audit_log WHERE action = 'market_watch.added'")
    row = await cur.fetchone()
    assert row is not None and row["n"] >= 3
    watched = MarketList.model_validate((await get(client, "/list", h, segment="izlediklerim")).json())
    assert [(i.segment, i.code) for i in watched.items][-3:] == [("abd", "AAPL"), ("kripto", "BTC"), ("abd", "KRGUS")]
    assert all(i.watched for i in watched.items)
    assert next(i for i in watched.items if i.code == "KRGUS").price is not None

    res = await client.delete(f"{API}/watch/abd/AAPL", headers=h)
    assert ("abd", "AAPL") not in {(i["segment"], i["code"]) for i in res.json()["items"]}
    res = await client.delete(f"{API}/watch/bist/KRGTK", headers=h)
    assert {"segment": "bist", "code": "KRGTK"} not in res.json()["items"]
    assert (await client.delete(f"{API}/watch/doviz/ONS", headers=h)).status_code == 200  # not on the list: fine


async def test_watch_unknown_and_full(
    client: httpx.AsyncClient, h: dict[str, str], owner_pg: DictConn, clean_watch: None
) -> None:
    for path in ("/watch/abd/ZZTOP", "/watch/kripto/NOPE", "/watch/bist/ZZABC"):
        res = await client.put(f"{API}{path}", headers=h)
        assert res.status_code == 404 and res.json()["code"] == "not_found", path
    assert (await client.put(f"{API}/watch/abd/aapl", headers=h)).status_code == 422
    for i in range(50):
        await owner_pg.execute(
            "INSERT INTO core.market_watch (segment, code, added_at) VALUES ('abd', %s, now())", (f"Q{i}",)
        )
    await owner_pg.commit()
    res = await client.put(f"{API}/watch/kripto/ETH", headers=h)
    assert res.status_code == 409 and res.json()["code"] == "watchlist_full"


async def _app_client(settings: Settings) -> AsyncIterator[httpx.AsyncClient]:
    app = create_test_app(settings)
    app.dependency_overrides[settings_dep] = lambda: settings
    async with LifespanManager(app) as manager:
        transport = httpx.ASGITransport(app=manager.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
            yield http
    assert getattr(app.state, "markets", None) is None  # the router's lifespan closed the hub


async def test_offline_answers_without_prices_and_is_not_stale(
    seeded: Any, migrated: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(markets_net, "fake_client", None)
    offline = migrated.model_copy(update={"prices_live": False})
    async for http in _app_client(offline):
        hh = bearer((await login(http))["access_token"])
        doc = MarketList.model_validate((await get(http, "/list", hh, segment="kripto")).json())
        assert not doc.stale and all(i.price is None for i in doc.items)
        bist = MarketList.model_validate((await get(http, "/list", hh, segment="bist")).json())
        assert len(bist.items) == 32 and bist.items[2].kaptan is not None
        assert (await get(http, "/quote/abd/KRGUS", hh)).status_code == 404  # nobody to ask
        assert (await get(http, "/quote/abd/AAPL", hh)).status_code == 200  # the catalog knows it
        chart = MarketChart.model_validate((await get(http, "/chart/bist/ORNEK", hh)).json())
        assert chart.points == [] and chart.prev_close is None
        found = MarketSearchResult.model_validate((await get(http, "/search", hh, q="bitcoin")).json())
        assert [(r.segment, r.code) for r in found.results] == [("kripto", "BTC"), ("kripto", "BCH")]
        spark = MarketSparklines.model_validate((await get(http, "/sparklines", hh, ids="kripto:BTC")).json())
        assert spark.series == {"kripto:BTC": []}


async def test_failing_providers_answer_stale(seeded: Any, migrated: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    def down(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        return httpx.Response(503, json={})

    monkeypatch.setattr(markets_net, "fake_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(down)))
    async for http in _app_client(migrated):
        hh = bearer((await login(http))["access_token"])
        doc = MarketList.model_validate((await get(http, "/list", hh, segment="doviz")).json())
        assert doc.stale and all(i.price is None for i in doc.items)
        doc = MarketList.model_validate((await get(http, "/list", hh, segment="kripto")).json())
        assert doc.stale
        assert (await get(http, "/heatmap", hh)).status_code == 200
    assert "data-api.binance.vision" in calls


async def test_an_index_quote_keeps_the_share_list_polled(
    client: httpx.AsyncClient, h: dict[str, str], fake: FakeMarkets
) -> None:
    await get(client, "/list", h, segment="bist")
    quotes = [c for c in fake.calls if c.endswith("/v7/finance/quote")]
    assert (await get(client, "/quote/endeks/XU030", h)).status_code == 200
    assert (await get(client, "/heatmap", h)).status_code == 200
    assert [c for c in fake.calls if c.endswith("/v7/finance/quote")] == quotes  # the fresh snapshot served both


async def test_every_answer_matches_the_panel_schema(client: httpx.AsyncClient, h: dict[str, str]) -> None:
    """The zod schemas of src/lib/domain/markets.ts decide; every endpoint's answer must validate against them."""
    cases: list[tuple[str, str, dict[str, str]]] = [
        ("MarketOverview", "/overview", {}),
        *(("MarketList", "/list", {"segment": s}) for s in ("izlediklerim", "bist", "abd", "kripto", "doviz")),
        ("MarketSparklines", "/sparklines", {"ids": "bist:ORNEK,abd:AAPL,kripto:BTC,doviz:ALTIN,kripto:NOPE"}),
        *(
            ("MarketQuote", f"/quote/{p}", {})
            for p in ("bist/ORNEK", "endeks/XU100", "abd/AAPL", "kripto/BTC", "doviz/ALTIN")
        ),
        *(("MarketChart", "/chart/bist/ORNEK", {"range": r}) for r in ("1g", "1h", "1a", "3a", "1y", "5y")),
        ("MarketChart", "/chart/kripto/BTC", {"range": "1h"}),
        ("MarketChart", "/chart/doviz/ALTIN", {"range": "1y"}),
        ("MarketHeatmap", "/heatmap", {}),
        ("MarketSearch", "/search", {"q": "örnek"}),
        ("MarketSearch", "/search", {"q": "bitcoin"}),
    ]
    for name, path, params in cases:
        res = await get(client, path, h, **params)
        assert res.status_code == 200, (path, params, res.text)
        assert_matches(name, res.json())
    put = await client.put(f"{API}/watch/abd/AAPL", headers=h)
    assert put.status_code == 200, put.text
    assert_matches("MarketWatchList", put.json())
    removed = await client.delete(f"{API}/watch/abd/AAPL", headers=h)
    assert_matches("MarketWatchList", removed.json())
