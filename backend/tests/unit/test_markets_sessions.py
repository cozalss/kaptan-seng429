"""Market state from the clock (kaptan.markets.sessions): BIST calendar, US hours with DST, FX week, crypto."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from kaptan.markets.sessions import bist_state, fx_state, state_for, us_state
from kaptan.prices.calendar import IST


def tr(y: int, mo: int, d: int, h: int, mi: int = 0) -> datetime:
    """An Istanbul wall time."""
    return datetime(y, mo, d, h, mi, tzinfo=IST)


@pytest.mark.parametrize(
    ("at", "state"),
    [
        (tr(2026, 12, 11, 9, 59), "closed"),  # Friday before the open
        (tr(2026, 12, 11, 10, 0), "open"),
        (tr(2026, 12, 11, 18, 9), "open"),  # closing auction
        (tr(2026, 12, 11, 18, 10), "closed"),
        (tr(2026, 12, 12, 12, 0), "closed"),  # Saturday
        (tr(2026, 10, 29, 12, 0), "closed"),  # Cumhuriyet Bayramı
        (tr(2026, 10, 28, 12, 29), "open"),  # half day
        (tr(2026, 10, 28, 12, 30), "closed"),
        (tr(2026, 5, 27, 11, 0), "closed"),  # Kurban Bayramı
    ],
)
def test_bist_follows_the_calendar(at: datetime, state: str) -> None:
    assert bist_state(at) == state


def test_bist_outside_the_calendar_years_is_closed() -> None:
    assert bist_state(datetime(2030, 1, 7, 9, 0, tzinfo=UTC)) == "closed"


@pytest.mark.parametrize(
    ("at", "state"),
    [
        # Winter (EST, UTC-5): 09:30 New York = 17:30 Istanbul.
        (tr(2026, 12, 11, 17, 29), "pre"),
        (tr(2026, 12, 11, 17, 30), "open"),
        (tr(2026, 12, 11, 23, 59), "open"),
        (datetime(2026, 12, 11, 21, 0, tzinfo=UTC), "post"),  # 16:00 New York
        (datetime(2026, 12, 12, 1, 0, tzinfo=UTC), "closed"),  # 20:00 New York
        (datetime(2026, 12, 11, 8, 59, tzinfo=UTC), "closed"),  # 03:59 New York
        (datetime(2026, 12, 11, 9, 0, tzinfo=UTC), "pre"),
        # Summer (EDT, UTC-4): 09:30 New York = 16:30 Istanbul.
        (tr(2026, 7, 14, 16, 30), "open"),
        (tr(2026, 7, 14, 16, 29), "pre"),
        (tr(2026, 7, 14, 23, 0), "post"),
        # The DST switch weekend (8 March 2026): Monday opens at 16:30 Istanbul.
        (tr(2026, 3, 9, 16, 30), "open"),
        (tr(2026, 3, 6, 16, 30), "pre"),  # Friday before: still EST, opens 17:30
        # Weekend and NYSE holidays.
        (tr(2026, 12, 12, 18, 0), "closed"),
        (tr(2026, 12, 25, 18, 0), "closed"),  # Christmas
        (tr(2026, 11, 26, 18, 0), "closed"),  # Thanksgiving
        (tr(2026, 11, 27, 20, 59), "open"),  # early close 13:00 New York
        (tr(2026, 11, 27, 21, 0), "post"),
    ],
)
def test_us_hours_follow_new_york_time(at: datetime, state: str) -> None:
    assert us_state(at) == state


def test_us_index_has_no_extended_hours() -> None:
    pre = tr(2026, 12, 11, 12, 0)
    assert us_state(pre) == "pre"
    assert us_state(pre, extended=False) == "closed"


@pytest.mark.parametrize(
    ("at", "state"),
    [
        (datetime(2026, 12, 11, 21, 59, tzinfo=UTC), "open"),  # Friday
        (datetime(2026, 12, 11, 22, 0, tzinfo=UTC), "closed"),
        (datetime(2026, 12, 12, 12, 0, tzinfo=UTC), "closed"),  # Saturday
        (datetime(2026, 12, 13, 21, 59, tzinfo=UTC), "closed"),  # Sunday
        (datetime(2026, 12, 13, 22, 0, tzinfo=UTC), "open"),
        (datetime(2026, 12, 9, 3, 0, tzinfo=UTC), "open"),  # Wednesday
    ],
)
def test_fx_trades_from_sunday_night_to_friday_night(at: datetime, state: str) -> None:
    assert fx_state(at) == state


def test_state_for_each_session_kind() -> None:
    saturday = tr(2026, 12, 12, 12, 0)
    assert state_for("crypto", saturday) == "always"
    assert state_for("bist", saturday) == "closed"
    assert state_for("us", saturday) == "closed"
    assert state_for("us_index", saturday) == "closed"
    assert state_for("fx", saturday) == "closed"


def test_naive_time_is_refused() -> None:
    with pytest.raises(ValueError, match="aware"):
        bist_state(datetime(2026, 12, 11, 12, 0))


@pytest.mark.parametrize(
    ("at", "state"),
    [
        # Summer (EDT): the week ends and starts at 17:00 New York = 21:00 UTC, not 22:00.
        (datetime(2027, 6, 11, 20, 59, tzinfo=UTC), "open"),  # Friday
        (datetime(2027, 6, 11, 21, 0, tzinfo=UTC), "closed"),
        (datetime(2027, 6, 13, 20, 59, tzinfo=UTC), "closed"),  # Sunday
        (datetime(2027, 6, 13, 21, 0, tzinfo=UTC), "open"),
    ],
)
def test_fx_week_turns_at_five_pm_new_york_all_year(at: datetime, state: str) -> None:
    assert fx_state(at) == state


@pytest.mark.parametrize(
    ("at", "state"),
    [
        (datetime(2028, 4, 14, 15, 0, tzinfo=UTC), "closed"),  # Good Friday 2028 (nyse.com)
        (datetime(2028, 7, 4, 15, 0, tzinfo=UTC), "closed"),  # Independence Day 2028
        (datetime(2028, 11, 24, 18, 30, tzinfo=UTC), "post"),  # day after Thanksgiving: closes 13:00
        (datetime(2028, 7, 3, 16, 0, tzinfo=UTC), "open"),  # early close day, before 13:00 New York
        (datetime(2028, 1, 3, 15, 0, tzinfo=UTC), "open"),  # 1 January 2028 is a Saturday: nothing observed
    ],
)
def test_nyse_calendar_reaches_2028(at: datetime, state: str) -> None:
    assert us_state(at) == state


def test_a_year_past_the_nyse_calendar_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("WARNING", logger="kaptan.markets"):
        us_state(datetime(2029, 3, 6, 15, 0, tzinfo=UTC))
    assert "NYSE" in caplog.text
