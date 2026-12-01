"""The evening price fetch: which tickers, which window, and the loop (scheduler jobs `eod_prices`, `market_prices`).

- **core** (`eod_prices`, 18:30): the day's eligible universe, the watchlist, held and pending tickers and XU100,
  from both sources (İş Yatırım raw + Yahoo open/adjusted). The exit, P&L and regime jobs wait for it.
- **market** (`market_prices`, after `eod_prices`): every other listed share, from İş Yatırım only (one request
  each, the source the 2022–26 archive used for its ~600 codes). "Listed" = an İş Yatırım raw bar in the last
  `MARKET_LOOKBACK_DAYS` days (that endpoint serves shares only) plus every stock an E1/E2 notice named in that
  span (a new listing has no bar yet). E1/E2 are not vetoed by R03 for any stock (kaptan.risk.universe_exempt),
  so their price and turnover must exist for R06 (edge ≥ 2 × cost) and R07 (ADV cap); the universe job reads
  the same bars, so without this the candidate list shrinks a little every evening.

Both fetch the last `REFILL_SESSIONS` sessions, not only `day`: İş Yatırım often has the day's bar only later
in the evening, and an evening that failed or was skipped heals the next one. Same request count, idempotent.
"""

from __future__ import annotations

import logging
from collections.abc import Collection, Sequence
from datetime import date, datetime, timedelta
from typing import Any, Final

from psycopg import DatabaseError

from kaptan.prices import ingest
from kaptan.prices.calendar import IST, CalendarRangeError, add_sessions
from kaptan.prices.http import SourceError

log = logging.getLogger("kaptan.prices.eod")

REFILL_SESSIONS: Final = 5
MARKET_LOOKBACK_DAYS: Final = 60
XU100: Final = "XU100"
EXEMPT_ROUTES: Final = ("E1", "E2")
#: The rest of the market comes from İş Yatırım only (raw close, turnover, market cap): one request a share.
MARKET_SOURCES: Final[tuple[ingest.Source, ...]] = ("isyatirim",)

CORE_TICKERS_SQL: Final = """
SELECT ticker FROM core.universe_daily WHERE d = %(day)s AND is_eligible
UNION SELECT ticker FROM core.watchlist
UNION SELECT ticker FROM trading.positions WHERE qty > 0
UNION SELECT ticker FROM trading.orders WHERE status IN ('pending_open', 'accepted')
ORDER BY ticker
"""
MARKET_TICKERS_SQL: Final = """
SELECT ticker FROM core.prices_daily
 WHERE source = 'isyatirim' AND price_basis = 'raw' AND d >= %(since)s AND d <= %(day)s
UNION
SELECT primary_ticker AS ticker FROM core.disclosures
 WHERE origin = 'kap' AND subject_route = ANY(%(routes)s) AND primary_ticker IS NOT NULL
   AND published_at >= %(since_ts)s
ORDER BY ticker
"""


def refill_start(day: date) -> date:
    """The first session the evening fetch asks for (`day` itself off the calendar's range)."""
    try:
        return add_sessions(day, -REFILL_SESSIONS)
    except CalendarRangeError:
        return day


async def _tickers(conn: Any, sql: str, params: Any) -> list[str]:
    async with conn.cursor() as cur:
        await cur.execute(sql, params)
        return [str(r["ticker"]) for r in await cur.fetchall()]


async def core_tickers(conn: Any, day: date) -> list[str]:
    return sorted({*await _tickers(conn, CORE_TICKERS_SQL, {"day": day}), XU100})


async def market_tickers(conn: Any, day: date) -> list[str]:
    """Every listed share that is not a core ticker, sorted."""
    since = day - timedelta(days=MARKET_LOOKBACK_DAYS)
    params = {
        "since": since,
        "day": day,
        "routes": list(EXEMPT_ROUTES),
        "since_ts": datetime.combine(since, datetime.min.time(), IST),
    }
    core = set(await core_tickers(conn, day))
    return [t for t in await _tickers(conn, MARKET_TICKERS_SQL, params) if t not in core]


async def fetch_many(
    conn: Any,
    client: Any,
    tickers: Sequence[str],
    day: date,
    now: datetime,
    sources: Collection[ingest.Source],
) -> dict[str, Any]:
    """Fetch and store each ticker over [refill_start(day), day]. A failing source, or a row the database
    refuses, skips that ticker (counted in `failed`, the rest is still stored)."""
    start = refill_start(day)
    stored, failed = 0, []
    for t in tickers:
        try:
            fetched = await ingest.fetch_ticker(client, t, start, day, sources)
            report = await ingest.store_fetched(conn, fetched, now)
        except (SourceError, DatabaseError) as exc:
            log.warning("prices %s: %s", t, type(exc).__name__)
            failed.append(t)
            continue
        stored += report.raw_rows
    return {"tickers": len(tickers), "from": start.isoformat(), "raw_rows": stored, "failed": failed}
