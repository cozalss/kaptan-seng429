"""Late entry ("geç yakalama", 06 §5.1, 2026-12-02): the next executable price of a notice whose §5 window passed
while KAPtan was off or behind. Pure.

    t_dec (Istanbul)                         late entry
    trading day, before 09:55                that day's opening auction
    trading day, 09:55 → 10:00               that day's continuous trading, order from 10:00
    trading day, 10:00 → 18:00 (half: close) that day's continuous trading, at once (the latest delayed price)
    otherwise                                the next session's opening auction

The §5 table itself (`kaptan.sizing.entry`) is untouched: an on-time notice never reaches this module.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from kaptan.prices.calendar import IST, SESSION_OPEN, is_trading_day, next_session, prev_session, session_close
from kaptan.sizing.entry import CONTINUOUS_END, EntryPlan
from kaptan.sizing.params import AUCTION_END


def late_entry_plan(t_dec: datetime) -> EntryPlan:
    """The next executable entry at `t_dec` (never None: an auction always comes)."""
    if t_dec.tzinfo is None:
        raise ValueError("timestamp must be timezone-aware")
    local = t_dec.astimezone(IST)
    d, t = local.date(), local.time()
    if is_trading_day(d):
        if t < AUCTION_END:
            return EntryPlan("next_open_auction", d, "late_open_auction")
        continuous_end = min(datetime.combine(d, CONTINUOUS_END, IST), session_close(d))
        if t < SESSION_OPEN:
            return EntryPlan("intraday_limit", d, "late_continuous", datetime.combine(d, SESSION_OPEN, IST))
        if local < continuous_end:
            return EntryPlan("intraday_limit", d, "late_continuous", t_dec)
    return EntryPlan("next_open_auction", next_session(d), "late_next_open")


def late_move(pub_close: Decimal | None, entry_ref: Decimal | None) -> Decimal | None:
    """entry_ref / pub_close − 1: how far the price went from the last close before the notice (None: unknown)."""
    if pub_close is None or entry_ref is None or pub_close <= 0:
        return None
    return entry_ref / pub_close - 1


def close_before(t_pub: datetime) -> date:
    """The session of the last close before the notice: its own day once that day's close (18:10) has passed."""
    d = t_pub.astimezone(IST).date()
    if is_trading_day(d) and session_close(d) <= t_pub:
        return d
    return prev_session(d)
