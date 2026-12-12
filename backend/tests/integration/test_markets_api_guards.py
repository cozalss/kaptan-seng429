"""/markets under pressure: concurrent stars, a provider that is down, and no pooled connection held on a provider."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
from asgi_lifespan import LifespanManager
from fastapi import FastAPI

from kaptan.api.deps import settings_dep
from kaptan.db import DictConn
from kaptan.domain.schemas.markets import MarketQuote
from kaptan.markets import net as markets_net
from kaptan.settings import Settings
from tests.conftest import bearer, login
from tests.harness.app import create_test_app
from tests.harness.clock import FIXTURE_ANCHOR
from tests.harness.outside import FakeMarkets

pytestmark = pytest.mark.integration

API = "/api/v1/markets"
UNAVAILABLE = {
    "detail": "Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene.",
    "code": "provider_unavailable",
}
Handler = Callable[[httpx.Request], httpx.Response]


async def app_client(settings: Settings, handler: Handler | None) -> AsyncIterator[tuple[httpx.AsyncClient, FastAPI]]:
    """An app whose market providers are `handler` (None = offline), with a logged-in client."""
    markets_net.fake_client = (
        None if handler is None else (lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    )
    app = create_test_app(settings)
    app.dependency_overrides[settings_dep] = lambda: settings
    async with LifespanManager(app) as manager:
        transport = httpx.ASGITransport(app=manager.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
            http.headers.update(bearer((await login(http))["access_token"]))
            yield http, app


@pytest.fixture
async def clean(owner_pg: DictConn, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[DictConn]:
    monkeypatch.setattr(markets_net, "fake_client", None)
    await owner_pg.execute("DELETE FROM core.market_watch")
    await owner_pg.commit()
    yield owner_pg
    await owner_pg.execute("DELETE FROM core.market_watch")
    await owner_pg.commit()


async def count(conn: DictConn, sql: str) -> int:
    cur = await conn.execute(sql)
    row = await cur.fetchone()
    assert row is not None
    return int(row["n"])


async def test_a_double_star_at_once_is_one_row_and_one_record(
    seeded: Any, migrated: Settings, clean: DictConn
) -> None:
    actions = (
        "SELECT count(*) AS n FROM audit.audit_log WHERE action = 'market_watch.added' AND entity_id = 'kripto:ETH'"
    )
    before = await count(clean, actions)
    async for http, _ in app_client(migrated, FakeMarkets(lambda: FIXTURE_ANCHOR)):
        results = await asyncio.gather(*(http.put(f"{API}/watch/kripto/ETH") for _ in range(4)))
        assert [r.status_code for r in results] == [200] * 4, [r.text for r in results]
    await clean.rollback()
    assert await count(clean, "SELECT count(*) AS n FROM core.market_watch") == 1
    assert await count(clean, actions) == before + 1


async def test_the_fifty_limit_holds_under_concurrent_stars(seeded: Any, migrated: Settings, clean: DictConn) -> None:
    for i in range(49):
        await clean.execute(
            "INSERT INTO core.market_watch (segment, code, added_at) VALUES ('abd', %s, now())", (f"Q{i}",)
        )
    await clean.commit()
    async for http, _ in app_client(migrated, FakeMarkets(lambda: FIXTURE_ANCHOR)):
        results = await asyncio.gather(http.put(f"{API}/watch/kripto/ETH"), http.put(f"{API}/watch/kripto/SOL"))
        assert sorted(r.status_code for r in results) == [200, 409], [r.text for r in results]
    await clean.rollback()
    assert await count(clean, "SELECT count(*) AS n FROM core.market_watch") == 50


async def test_a_provider_that_is_down_is_not_an_unknown_symbol(
    seeded: Any, migrated: Settings, clean: DictConn
) -> None:
    def down(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={})

    await clean.execute("INSERT INTO core.market_watch (segment, code, added_at) VALUES ('abd', 'KRGWX', now())")
    await clean.commit()
    async for http, _ in app_client(migrated, down):
        for path in ("/quote/abd/KRGUS", "/chart/abd/KRGUS"):
            res = await http.get(f"{API}{path}")
            assert res.status_code == 503 and res.json() == UNAVAILABLE, (path, res.text)
        res = await http.put(f"{API}/watch/abd/KRGUS")
        assert res.status_code == 503 and res.json() == UNAVAILABLE
        watched = await http.get(f"{API}/quote/abd/KRGWX")  # on the watch list: never a 404 for a provider's sake
        assert watched.status_code == 200, watched.text
        doc = MarketQuote.model_validate(watched.json())
        assert doc.watched and doc.price is None
        assert (await http.get(f"{API}/chart/abd/KRGWX")).status_code == 200
        assert (await http.put(f"{API}/watch/abd/KRGWX")).status_code == 200


async def test_offline_watched_symbols_still_answer(seeded: Any, migrated: Settings, clean: DictConn) -> None:
    await clean.execute("INSERT INTO core.market_watch (segment, code, added_at) VALUES ('abd', 'KRGWX', now())")
    await clean.commit()
    offline = migrated.model_copy(update={"prices_live": False})
    async for http, _ in app_client(offline, None):
        assert (await http.get(f"{API}/quote/abd/KRGUS")).status_code == 404  # nobody to ask, not on the list
        res = await http.get(f"{API}/quote/abd/KRGWX")
        assert res.status_code == 200 and res.json()["price"] is None


async def test_no_pooled_connection_is_held_while_a_provider_answers(
    seeded: Any, migrated: Settings, clean: DictConn
) -> None:
    fake = FakeMarkets(lambda: FIXTURE_ANCHOR)
    in_use: list[tuple[str, int]] = []
    holder: dict[str, FastAPI] = {}

    def watching(request: httpx.Request) -> httpx.Response:
        stats = holder["app"].state.pool.get_stats()
        in_use.append((request.url.path, stats["pool_size"] - stats["pool_available"]))
        return fake(request)

    async for http, app in app_client(migrated, watching):
        holder["app"] = app
        for path in (
            "/quote/abd/KRGUS",
            "/chart/abd/KRGUS?range=1h",
            "/chart/bist/ORNEK",
            "/list?segment=bist",
            "/overview",
            "/heatmap",
            "/search?q=koru",
        ):
            assert (await http.get(f"{API}{path}")).status_code == 200, path
        assert (await http.put(f"{API}/watch/abd/KRGUS")).status_code == 200
    assert in_use and all(n == 0 for _, n in in_use), in_use
