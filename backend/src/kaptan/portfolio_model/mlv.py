"""MLV-N10-L200, the frozen monthly basket (docs/proje/faktor-stratejileri.md). Pure, no I/O.

The one copy of the selection: `scripts/factor_backtest.py` (the backtest) and the live list (`basket.py`) both
call it, so they cannot drift. Signal: closes up to the session before the rebalance day; universe: priced on both
days, >= 252 own sessions with >= 200 daily returns, top 200 by the median TL turnover of the last 60 sessions;
score: percentile rank of 12-1 momentum + percentile rank of (-volatility); the 10 best, equal weight.
"""

from __future__ import annotations

import bisect
import statistics
from dataclasses import dataclass
from datetime import date
from typing import Final

HISTORY: Final = 252
MIN_RETURNS: Final = 200
SKIP: Final = 21
MOM6_LAG: Final = 126
LIQ_WINDOW: Final = 60
#: A month's rebalance day: its last session priced for >= 90 % of the month's best count.
COVERAGE: Final = 0.90
MLV_N: Final = 10
MLV_LIQ: Final = 200
STRATEGY_ID: Final = f"MLV-N{MLV_N}-L{MLV_LIQ}"


@dataclass(frozen=True, slots=True)
class Stock:
    dates: list[date]
    close: list[float]  # adjusted
    high: list[float | None]  # adjusted
    low: list[float | None]
    turnover: list[float | None]  # raw TL


@dataclass(frozen=True, slots=True)
class Feats:
    mom12: float
    mom6: float
    rev1: float
    vol: float
    liq: float


def adjust_factors(acts: list[tuple[date, float]], dates: list[date]) -> list[float]:
    """core.prices_daily_adj: per date, the product of the action factors with ex_date > that date."""
    acts = sorted(acts)
    out, f, j = [1.0] * len(dates), 1.0, len(acts)
    for i in range(len(dates) - 1, -1, -1):
        while j > 0 and acts[j - 1][0] > dates[i]:
            j -= 1
            f *= acts[j][1]
        out[i] = f
    return out


def idx_on(s: Stock, d: date) -> int | None:
    i = bisect.bisect_left(s.dates, d)
    return i if i < len(s.dates) and s.dates[i] == d else None


def features(s: Stock, i: int) -> Feats | None:
    """i = index of the signal session in the stock's own rows."""
    if i < HISTORY:
        return None
    c = s.close
    rets = [c[k] / c[k - 1] - 1 for k in range(i - HISTORY + 1, i + 1) if c[k - 1] > 0]
    liq = [x for x in s.turnover[i - LIQ_WINDOW + 1 : i + 1] if x is not None]
    if len(rets) < MIN_RETURNS or len(liq) * 2 < LIQ_WINDOW or min(c[i - HISTORY], c[i - SKIP], c[i - MOM6_LAG]) <= 0:
        return None
    return Feats(
        mom12=c[i - SKIP] / c[i - HISTORY] - 1,
        mom6=c[i - SKIP] / c[i - MOM6_LAG] - 1,
        rev1=c[i] / c[i - SKIP] - 1,
        vol=statistics.stdev(rets),
        liq=statistics.median(liq),
    )


def liquid_pool(stocks: dict[str, Stock], signal_day: date, trade_day: date, liq_top: int) -> dict[str, Feats]:
    """Stocks priced on both days with features at `signal_day`, the `liq_top` most liquid."""
    pool: dict[str, Feats] = {}
    for t, s in stocks.items():
        i = idx_on(s, signal_day)
        if i is None or idx_on(s, trade_day) is None:
            continue
        f = features(s, i)
        if f is not None:
            pool[t] = f
    keep = sorted(pool, key=lambda t: (-pool[t].liq, t))[:liq_top]
    return {t: pool[t] for t in keep}


def pct_rank(vals: dict[str, float]) -> dict[str, float]:
    order = sorted(vals, key=lambda t: (vals[t], t))
    n = max(len(order) - 1, 1)
    return {t: k / n for k, t in enumerate(order)}


def mlv_scores(u: dict[str, Feats]) -> dict[str, float]:
    mom = pct_rank({t: f.mom12 for t, f in u.items()})
    low = pct_rank({t: -f.vol for t, f in u.items()})
    return {t: mom[t] + low[t] for t in u}


def top_n(score: dict[str, float], n: int) -> list[str]:
    return sorted(score, key=lambda t: (-score[t], t))[:n]


def select_mlv(
    stocks: dict[str, Stock], signal_day: date, trade_day: date, n: int = MLV_N, liq_top: int = MLV_LIQ
) -> list[str]:
    """The basket bought at `trade_day`'s close, best first."""
    return top_n(mlv_scores(liquid_pool(stocks, signal_day, trade_day, liq_top)), n)
