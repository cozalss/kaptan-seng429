"""GET /me/month-basket and its loader against the test database (the monthly MLV list)."""

from __future__ import annotations

import math
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest

from kaptan.db import DictConn
from kaptan.portfolio_model import live
from tests.conftest import bearer, login
from tests.contract.harness import assert_matches

pytestmark = pytest.mark.integration

TICKERS = [f"ZQB{k:02d}" for k in range(12)]
INSERT = """
INSERT INTO core.prices_daily (ticker, d, close, volume, turnover_try, price_basis, source)
VALUES (%s, %s, %s, 1000, %s, 'raw', 'isyatirim')
"""


def _sessions(start: date, end: date) -> list[date]:
    out, d = [], start
    while d <= end:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


DAYS = _sessions(date(2029, 1, 1), date(2030, 1, 31))  # far from any real row: nothing else is in the window


@pytest.fixture
async def prices(owner_pg: DictConn) -> AsyncIterator[None]:
    rows = []
    for k, t in enumerate(TICKERS):
        for i, d in enumerate(DAYS):
            close = 10 * math.exp(0.0005 * k * i) * (1 + (0.002 * (12 - k)) * (1 if i % 2 else -1))
            rows.append((t, d, round(close, 4), 1_000_000 + k))
    async with owner_pg.cursor() as cur:
        await cur.executemany(INSERT, rows)
    await owner_pg.commit()
    live._cache.clear()
    try:
        yield
    finally:
        await owner_pg.execute("DELETE FROM core.prices_daily WHERE ticker = ANY(%s)", (TICKERS,))
        await owner_pg.commit()
        live._cache.clear()


async def test_it_needs_a_session(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/v1/me/month-basket")).status_code == 401


async def test_the_shape_matches_the_panel(client: httpx.AsyncClient) -> None:
    live._cache.clear()
    h = bearer((await login(client))["access_token"])
    res = await client.get("/api/v1/me/month-basket", headers=h)
    assert res.status_code == 200
    doc = res.json()
    assert doc["strategy"] == "MLV-N10-L200"
    assert_matches("MonthBasket", doc)


async def test_the_list_of_the_ended_month_with_new_kept_and_left(owner_pg: DictConn, prices: None) -> None:
    now = datetime(2030, 2, 4, 9, 0, tzinfo=UTC)
    doc = await live.month_basket(owner_pg, now)
    assert doc["as_of"] == date(2030, 1, 31) and doc["signal_day"] == date(2030, 1, 30)
    assert doc["previous_as_of"] == date(2029, 12, 31)
    assert len(doc["items"]) == 10 and doc["pool_n"] == 12
    assert {i["weight"] for i in doc["items"]} == {0.1}
    assert {i["status"] for i in doc["items"]} <= {"new", "kept"}
    kept = [i["ticker"] for i in doc["items"] if i["status"] == "kept"]
    assert len(kept) + len(doc["left"]) == 10  # last month's ten: still in, or left
    assert doc["data_note_tr"] is None
    assert await live.month_basket(owner_pg, now) is doc  # cached


async def test_without_prices_it_says_so_plainly(owner_pg: DictConn) -> None:
    live._cache.clear()
    doc = await live.month_basket(owner_pg, datetime(2040, 1, 10, 9, 0, tzinfo=UTC))
    assert doc["items"] == [] and doc["as_of"] is None
    assert "çıkarılamadı" in doc["data_note_tr"]
