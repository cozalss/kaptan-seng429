"""When an evening E1/E2 waits for the day's closes (kaptan.agents.price_wait)."""

from __future__ import annotations

from datetime import date, datetime

from kaptan.agents.price_wait import session_being_stored
from kaptan.prices.calendar import IST

MON = date(2027, 2, 1)  # a session day


def at(h: int, m: int, day: date = MON) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, tzinfo=IST)


def test_the_wait_covers_the_evening_price_jobs_only() -> None:
    assert session_being_stored(at(18, 29)) is None  # the close is not due yet: the run reads yesterday's
    assert session_being_stored(at(18, 31)) == MON
    assert session_being_stored(at(19, 14)) == MON
    assert session_being_stored(at(19, 16)) is None  # bounded: a halted share never gets a bar
    assert session_being_stored(at(11, 0)) is None


def test_no_wait_on_a_day_without_a_session() -> None:
    assert session_being_stored(at(18, 40, date(2027, 1, 30))) is None  # Saturday
    assert session_being_stored(at(18, 40, date(1990, 1, 2))) is None  # off the calendar
