"""An evening E1/E2 waits (bounded) for its share's close of the day before it runs.

The evening price jobs store the day's close from `close_known_at` (18:30) on: `eod_prices` first (the universe,
XU100, ~2–6 min), then `market_prices` (every other share, alphabetical, ~23 min). A run started in between reads
a series that ends the session before: the returns and the 5-day leak run-up of the day are unknown (LEAK.ret5d
"bilinmiyor"), and an E1/E2 outside the universe is exactly the stock that comes last. Such a row is `deferred`
with `AWAITING_PRICES` (kaptan.agents.feed); the feed's minute sweep puts it back on the stream, and it runs once
the share's and XU100's bars of the day exist, or when `CLOSE_WAIT` has passed (a halted share never gets one).
The entry of an evening E1/E2 is the next morning's auction, so the wait never closes its window.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Final

from kaptan.evidence.params import BENCHMARK
from kaptan.prices.calendar import IST, CalendarRangeError, close_known_at, is_trading_day
from kaptan.risk.universe_exempt import universe_exempt

AWAITING_PRICES: Final = "awaiting_prices"
#: eod_prices + market_prices took ≈ 29 min (2026-12-01/02); the rest is margin for a slow evening.
CLOSE_WAIT: Final = timedelta(minutes=45)

BARS_SQL: Final = """
SELECT EXISTS (SELECT 1 FROM core.prices_daily WHERE ticker = ANY(core.ticker_codes(%(t)s)) AND d = %(d)s
                  AND source = 'isyatirim' AND price_basis = 'raw') AS stock,
       EXISTS (SELECT 1 FROM core.prices_daily WHERE ticker = %(b)s AND d = %(d)s) AS bench
"""


def session_being_stored(now: datetime) -> date | None:
    """The session whose closes the evening jobs are storing at `now` (within `CLOSE_WAIT`), else None."""
    day = now.astimezone(IST).date()
    try:
        if not is_trading_day(day):
            return None
    except CalendarRangeError:
        return None
    known = close_known_at(day)
    return day if known < now < known + CLOSE_WAIT else None


async def waits_for_close(conn: Any, ticker: str, route: str | None, now: datetime) -> bool:
    """True: this E1/E2 should wait, its share's (or XU100's) close of the day is not stored yet."""
    if not universe_exempt(route):
        return False
    day = session_being_stored(now)
    if day is None:
        return False
    async with conn.cursor() as cur:
        await cur.execute(BARS_SQL, {"t": ticker, "d": day, "b": BENCHMARK})
        row = await cur.fetchone()
    return row is None or not (row["stock"] and row["bench"])
