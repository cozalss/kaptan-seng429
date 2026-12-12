"""Whether a market is open, from the clock alone (never from a provider's flag).

- BIST: 10:00 to the session close (18:10, 12:30 on half days) on BIST trading days (`prices/calendar.py`).
- US stocks: New York time, so daylight saving is handled by the zone: pre 04:00–09:30, open 09:30–16:00 (13:00 on
  early-close days), post until 20:00, on NYSE trading days. Indices have no extended hours (`extended=False`).
  NYSE_HOLIDAYS / NYSE_EARLY_CLOSE run through 2028 (nyse.com/markets/hours-calendars, read 2026-12-12); past
  that year only weekends close the market and a warning is logged once a year: extend the lists then.
- FX and spot gold: Sunday 17:00 to Friday 17:00 New York time (22:00 UTC in winter, 21:00 UTC in summer).
- Crypto: always.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, time
from functools import cache
from typing import Final, Literal
from zoneinfo import ZoneInfo

from kaptan.markets.models import MarketState
from kaptan.prices.calendar import IST, SESSION_OPEN, CalendarRangeError, is_trading_day, session_close

log = logging.getLogger("kaptan.markets")

SessionKind = Literal["bist", "us", "us_index", "fx", "crypto"]

NEW_YORK: Final = ZoneInfo("America/New_York")
US_PRE: Final = time(4, 0)
US_OPEN: Final = time(9, 30)
US_CLOSE: Final = time(16, 0)
US_EARLY_CLOSE: Final = time(13, 0)
US_POST_END: Final = time(20, 0)
#: The FX week opens Sunday and closes Friday at 17:00 New York time.
FX_ROLL: Final = time(17, 0)
FRIDAY: Final = 4
SATURDAY: Final = 5
SUNDAY: Final = 6
#: NYSE full-day holidays (nyse.com, 2026–2028; 1 January 2028 is a Saturday and is not observed).
NYSE_HOLIDAYS: Final = frozenset(
    {
        date(2026, 1, 1), date(2026, 1, 19), date(2026, 2, 16), date(2026, 4, 3), date(2026, 5, 25),
        date(2026, 6, 19), date(2026, 7, 3), date(2026, 9, 7), date(2026, 11, 26), date(2026, 12, 25),
        date(2027, 1, 1), date(2027, 1, 18), date(2027, 2, 15), date(2027, 3, 26), date(2027, 5, 31),
        date(2027, 6, 18), date(2027, 7, 5), date(2027, 9, 6), date(2027, 11, 25), date(2027, 12, 24),
        date(2028, 1, 17), date(2028, 2, 21), date(2028, 4, 14), date(2028, 5, 29), date(2028, 6, 19),
        date(2028, 7, 4), date(2028, 9, 4), date(2028, 11, 23), date(2028, 12, 25),
    }
)  # fmt: skip
NYSE_EARLY_CLOSE: Final = frozenset(
    {date(2026, 11, 27), date(2026, 12, 24), date(2027, 11, 26), date(2028, 7, 3), date(2028, 11, 24)}
)
NYSE_LAST_YEAR: Final = 2028


@cache
def _warn_past_calendar(year: int) -> None:
    log.warning("markets: no NYSE holidays known for %s; extend NYSE_HOLIDAYS in markets/sessions.py", year)


def _aware(now: datetime) -> datetime:
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    return now


def bist_state(now: datetime) -> MarketState:
    local = _aware(now).astimezone(IST)
    day = local.date()
    try:
        trading = is_trading_day(day)
    except CalendarRangeError:
        return "closed"
    if not trading:
        return "closed"
    opens = datetime.combine(day, SESSION_OPEN, IST)
    return "open" if opens <= local < session_close(day) else "closed"


def us_state(now: datetime, *, extended: bool = True) -> MarketState:
    local = _aware(now).astimezone(NEW_YORK)
    day, clock = local.date(), local.time()
    if day.year > NYSE_LAST_YEAR:
        _warn_past_calendar(day.year)
    if day.weekday() >= 5 or day in NYSE_HOLIDAYS:
        return "closed"
    close = US_EARLY_CLOSE if day in NYSE_EARLY_CLOSE else US_CLOSE
    if US_OPEN <= clock < close:
        return "open"
    if not extended:
        return "closed"
    if US_PRE <= clock < US_OPEN:
        return "pre"
    if close <= clock < US_POST_END:
        return "post"
    return "closed"


def fx_state(now: datetime) -> MarketState:
    local = _aware(now).astimezone(NEW_YORK)
    weekday, clock = local.weekday(), local.time()
    if weekday == SATURDAY or (weekday == FRIDAY and clock >= FX_ROLL) or (weekday == SUNDAY and clock < FX_ROLL):
        return "closed"
    return "open"


def state_for(kind: SessionKind, now: datetime) -> MarketState:
    if kind == "crypto":
        return "always"
    if kind == "bist":
        return bist_state(now)
    if kind == "fx":
        return fx_state(now)
    return us_state(now, extended=kind == "us")
