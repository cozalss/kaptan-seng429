"""Which missed notices "geç yakalama" may still pick up, and how a late suggestion says so. Pure.

Lookback: notices published since 00:00 Istanbul of the previous trading session (no older). On a Wednesday
that is Tuesday 00:00, on a Saturday Friday 00:00. Anything older stays as it ended.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time
from typing import Final

from kaptan.prices.calendar import IST, CalendarRangeError, prev_session

LATE_CATCH: Final = "late_catch"  # the feed row's reason while a caught-up row waits for its run
LATE_LOOKBACK_GONE: Final = "late_lookback"  # a caught-up row that could not run before the lookback passed it


@dataclass(frozen=True, slots=True)
class LateCatch:
    """A run in late mode: when the notice was published, when KAPtan first saw it, when catch-up took it."""

    published_at: datetime
    seen_at: datetime
    caught_at: datetime

    def label_tr(self) -> str:
        """ "Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)" (a day apart: the date too)."""
        pub, seen = self.published_at.astimezone(IST), self.seen_at.astimezone(IST)
        pub_s = f"{pub:%H:%M}" if pub.date() == seen.date() else f"{pub:%d.%m %H:%M}"
        return f"Geç yakalandı (bildirim {pub_s}, KAPtan {seen:%H:%M}'de gördü)"


def lookback_start(now: datetime) -> datetime:
    """00:00 Istanbul of the last trading session strictly before `now`'s Istanbul day."""
    day = now.astimezone(IST).date()
    try:
        prev = prev_session(day)
    except CalendarRangeError:
        return datetime.combine(day, time(0), IST)  # off the calendar: today only
    return datetime.combine(prev, time(0), IST)


def in_lookback(published_at: datetime, now: datetime) -> bool:
    return lookback_start(now) <= published_at <= now
