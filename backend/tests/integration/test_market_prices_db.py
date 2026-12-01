"""The evening price fetch covers every listed share, not only the universe (kaptan.prices.eod).

E1/E2 are not vetoed by R03 for any stock, so their price and turnover (R06 edge vs cost, R07 ADV cap) must
exist for all of them. Network sources are faked; the connection is rolled back.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

import pytest

from kaptan.db import DictConn
from kaptan.prices import eod
from kaptan.prices.calendar import IST, add_sessions
from kaptan.settings import Settings
from kaptan.workers import scheduler as s
from tests.integration.test_scheduler_jobs_db import ctx_for

pytestmark = pytest.mark.integration

DAY = date(2027, 1, 11)
NOW = datetime(2027, 1, 11, 21, 0, tzinfo=IST)
BAR_SQL = """
INSERT INTO core.prices_daily (ticker, d, close, turnover_try, price_basis, source)
VALUES (%s, %s, 10, 1000000, 'raw', 'isyatirim')
"""
DISCLOSURE_SQL = """
INSERT INTO core.disclosures (disclosure_index, disclosure_oid, stock_codes, primary_ticker, company_name,
  disclosure_class, disclosure_type, subject, summary, reason, subject_route, subject_map_version, published_at,
  first_seen_at, available_at, ingest_source, origin, visible)
VALUES (%s, %s, %s, %s, 'Test A.Ş.', 'ODA', 'ODA', 'Pay Alım Satım Bildirimi', '', 'NEW', %s, 'subject_map.v1',
  %s, %s, %s, 'live', 'kap', true)
"""


async def _bar(pg: DictConn, ticker: str, d: date) -> None:
    await pg.execute(BAR_SQL, (ticker, d))


async def _disclosure(pg: DictConn, idx: int, ticker: str, route: str, at: datetime) -> None:
    await pg.execute(DISCLOSURE_SQL, (idx, f"{idx:032x}", [ticker], ticker, route, at, at, at))


async def _no_commit() -> None:
    return None


def test_refill_starts_a_few_sessions_back_so_a_missed_evening_heals() -> None:
    assert eod.refill_start(DAY) == add_sessions(DAY, -eod.REFILL_SESSIONS)
    assert eod.REFILL_SESSIONS >= 5  # a whole week of missed evenings comes back the next evening


def test_market_prices_runs_after_eod_prices_so_the_book_is_priced_first() -> None:
    job = s.BY_NAME["market_prices"]
    assert job.after == "eod_prices" and job.days == "trading"
    assert job.timeout_s >= 90 * 60  # ~650 polite requests at 2 s


async def test_market_tickers_are_every_recently_traded_share_and_every_e1_e2_stock(
    pg: DictConn, migrated: Settings
) -> None:
    await _bar(pg, "ZZMKT", DAY - timedelta(days=12))
    await _bar(pg, "ZZOLD", DAY - timedelta(days=eod.MARKET_LOOKBACK_DAYS + 20))
    await _disclosure(pg, 991_100_001, "ZZINS", "E2", NOW - timedelta(days=2))
    await _disclosure(pg, 991_100_002, "ZZBUY", "E1", NOW - timedelta(days=1))
    await _disclosure(pg, 991_100_003, "ZZCON", "E3", NOW - timedelta(days=1))
    core = set(await eod.core_tickers(pg, DAY))
    market = await eod.market_tickers(pg, DAY)
    assert {"ZZMKT", "ZZINS", "ZZBUY"} <= set(market)
    assert "ZZOLD" not in market and "ZZCON" not in market
    assert s.XU100 in core and not core & set(market)  # the book's tickers are fetched once, by eod_prices
    assert market == sorted(market)


async def test_market_job_fetches_each_share_from_isyatirim_over_the_refill_window(
    pg: DictConn, migrated: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from kaptan.prices import ingest
    from kaptan.prices.http import SourceError

    await _bar(pg, "ZZMKT", DAY - timedelta(days=3))
    await _bar(pg, "ZZBAD", DAY - timedelta(days=3))
    calls: list[tuple[str, date, date, tuple[str, ...]]] = []

    async def fake_fetch(client: Any, ticker: str, start: date, end: date, sources: Any = ()) -> Any:
        calls.append((ticker, start, end, tuple(sources)))
        if ticker == "ZZBAD":
            raise SourceError("down")
        return ticker

    async def fake_store(conn: Any, fetched: Any, at: datetime) -> Any:
        return type("R", (), {"raw_rows": 2})()

    monkeypatch.setattr(ingest, "fetch_ticker", fake_fetch)
    monkeypatch.setattr(ingest, "store_fetched", fake_store)
    monkeypatch.setattr(pg, "commit", _no_commit)
    out = await s.job_market_prices(pg, ctx_for(migrated), DAY, NOW)
    by = {c[0]: c for c in calls}
    assert by["ZZMKT"] == ("ZZMKT", eod.refill_start(DAY), DAY, ("isyatirim",))
    assert out["failed"] == ["ZZBAD"] and out["tickers"] == len(calls)
    assert out["raw_rows"] == 2 * (len(calls) - 1)


async def test_eod_job_refills_the_book_from_both_sources(
    pg: DictConn, migrated: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from kaptan.prices import ingest

    seen: list[tuple[date, tuple[str, ...]]] = []

    async def fake_fetch(client: Any, ticker: str, start: date, end: date, sources: Any = ()) -> Any:
        seen.append((start, tuple(sources)))
        return ticker

    async def fake_store(conn: Any, fetched: Any, at: datetime) -> Any:
        return type("R", (), {"raw_rows": 1})()

    monkeypatch.setattr(ingest, "fetch_ticker", fake_fetch)
    monkeypatch.setattr(ingest, "store_fetched", fake_store)
    monkeypatch.setattr(pg, "commit", _no_commit)
    await s.job_eod_prices(pg, ctx_for(migrated), DAY, NOW)
    assert seen and all(x == (eod.refill_start(DAY), ingest.ALL_SOURCES) for x in seen)
