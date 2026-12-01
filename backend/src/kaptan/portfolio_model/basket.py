"""This month's MLV basket and last month's, from stored prices (GET /me/month-basket). Pure, no I/O.

The month's rebalance day follows the backtest's rule (`month_end_days`); only months that have ended count, so
the list shown during a month is the one bought at the previous month's rebalance close. `compare` marks each name
new or kept against last month's list and names the ones that left.
"""

from __future__ import annotations

import bisect
from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import Final, Literal

from kaptan.portfolio_model.mlv import COVERAGE, MLV_LIQ, Stock, liquid_pool, mlv_scores, top_n

Status = Literal["new", "kept"]
#: A rebalance day priced for fewer names than this share of the window's best day gets a plain warning.
THIN_SHARE: Final = 0.90


def month_end_days(counts: Mapping[date, int]) -> dict[tuple[int, int], date]:
    """(year, month) → its last session priced for >= COVERAGE × the month's best count."""
    by_month: dict[tuple[int, int], list[date]] = defaultdict(list)
    for d, n in counts.items():
        if n > 0:
            by_month[(d.year, d.month)].append(d)
    out = {}
    for ym in sorted(by_month):
        ds = by_month[ym]
        top = max(counts[d] for d in ds)
        out[ym] = max(d for d in ds if counts[d] >= COVERAGE * top)
    return out


def previous_months(days: Mapping[tuple[int, int], date], today: date) -> list[date]:
    """Rebalance days of the months before `today`'s month, oldest first."""
    return [days[ym] for ym in sorted(days) if ym < (today.year, today.month)]


def compare(now: list[str], before: list[str] | None) -> tuple[list[tuple[str, Status]], list[str]]:
    """Each name of `now` with new/kept, and the names of `before` that are gone (first list: all new)."""
    prev = set(before or ())
    items: list[tuple[str, Status]] = [(t, "kept" if t in prev else "new") for t in now]
    return items, [t for t in (before or ()) if t not in set(now)]


@dataclass(frozen=True, slots=True)
class Pick:
    as_of: date
    signal_day: date
    tickers: list[str]
    pool_n: int
    priced_n: int


@dataclass(frozen=True, slots=True)
class Baskets:
    current: Pick
    previous: Pick | None
    #: The most names priced on one day of the window (to say when a rebalance day was thin).
    best_priced_n: int

    @property
    def thin(self) -> bool:
        return self.current.priced_n < THIN_SHARE * self.best_priced_n


def counts_of(stocks: Mapping[str, Stock]) -> dict[date, int]:
    out: dict[date, int] = defaultdict(int)
    for s in stocks.values():
        for d in s.dates:
            out[d] += 1
    return dict(out)


def _pick(stocks: dict[str, Stock], calendar: list[date], counts: Mapping[date, int], r: date, n: int) -> Pick | None:
    k = bisect.bisect_left(calendar, r)
    if k == 0:
        return None
    sig = calendar[k - 1]
    pool = liquid_pool(stocks, sig, r, MLV_LIQ)
    if not pool:
        return None
    return Pick(r, sig, top_n(mlv_scores(pool), n), len(pool), counts[r])


def latest_baskets(stocks: dict[str, Stock], today: date, n: int = 10) -> Baskets | None:
    """The basket of the last ended month and the one before it; None when the data cannot give one."""
    counts = counts_of(stocks)
    calendar = sorted(counts)
    days = previous_months(month_end_days(counts), today)
    picks = [p for r in days[-2:] if (p := _pick(stocks, calendar, counts, r, n)) is not None]
    if not picks or picks[-1].as_of != days[-1]:
        return None
    previous = picks[0] if len(picks) == 2 else None
    return Baskets(picks[-1], previous, max(counts.values()))
