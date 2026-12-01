"""GET /me/month-basket: the MLV list from the stored İş Yatırım prices, computed on request and cached.

Read-only. The same rows the backtest exports (`core.prices_daily`, source 'isyatirim', raw basis, adjusted with
`core.corporate_actions`), so the live list is the backtest's list for that rebalance day. The result only
changes when a month ends or prices arrive, so it is kept for an hour per Istanbul day.
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Final

from kaptan.portfolio_model.basket import Baskets, compare, latest_baskets
from kaptan.portfolio_model.mlv import HISTORY, MLV_N, STRATEGY_ID, Stock, adjust_factors
from kaptan.prices import calendar as bist
from kaptan.reference._sql import Conn, fetch_all

#: Two rebalances back need ~2 months + 252 sessions of closes before them: 700 calendar days is ample.
WINDOW_DAYS: Final = 700
CACHE_TTL_S: Final = 3600.0
PRICES_SQL: Final = """
SELECT ticker, d, close, volume, turnover_try FROM core.prices_daily
 WHERE source = 'isyatirim' AND price_basis = 'raw' AND d >= %s AND d <= %s
 ORDER BY ticker, d
"""
ACTIONS_SQL: Final = "SELECT ticker, ex_date, factor FROM core.corporate_actions"
NAMES_SQL: Final = "SELECT ticker, name FROM core.issuers WHERE ticker = ANY(%s)"
NO_DATA_TR: Final = (
    "Bu ayın listesi çıkarılamadı: son 12 ayın günlük fiyatları yeterli değil. "
    "Fiyatlar yüklenince kendiliğinden görünür."
)
THIN_TR: Final = (
    "Not: bu listenin seçildiği gün fiyatı kayıtlı hisse sayısı az ({n} / {best}); liste eksik veriyle seçildi."
)

_cache: dict[date, tuple[float, dict[str, Any]]] = {}


def _f(x: Any) -> float | None:
    return None if x is None else float(x)


async def load_stocks(conn: Conn, today: date) -> dict[str, Stock]:
    """Adjusted daily series per ticker over the window (the backtest's `Data`, without a file)."""
    rows = await fetch_all(conn, PRICES_SQL, (today - timedelta(days=WINDOW_DAYS), today))
    acts: dict[str, list[tuple[date, float]]] = defaultdict(list)
    for a in await fetch_all(conn, ACTIONS_SQL):
        acts[str(a["ticker"])].append((a["ex_date"], float(a["factor"])))
    series: dict[str, list[tuple[date, float, float | None]]] = defaultdict(list)
    for r in rows:
        close, vol, to = float(r["close"]), _f(r["volume"]), _f(r["turnover_try"])
        turnover = to if to is not None else (close * vol if vol is not None else None)
        series[str(r["ticker"])].append((r["d"], close, turnover))
    out: dict[str, Stock] = {}
    for t, xs in series.items():
        if len(xs) <= HISTORY:  # never enough history for a signal
            continue
        ds = [x[0] for x in xs]
        closes = [x[1] * k for x, k in zip(xs, adjust_factors(acts.get(t, []), ds), strict=True)]
        none: list[float | None] = [None] * len(xs)
        out[t] = Stock(ds, closes, none, none, [x[2] for x in xs])
    return out


def next_rebalance(today: date) -> date | None:
    """The last BIST session of `today`'s month (the planned day; data gaps can move it a few days earlier)."""
    first_next = date(today.year + today.month // 12, today.month % 12 + 1, 1)
    try:
        last = bist.prev_session(first_next)
    except bist.CalendarRangeError:
        return None
    return last if last >= today else None


def document(b: Baskets | None, names: dict[str, str], today: date) -> dict[str, Any]:
    nxt = next_rebalance(today)
    if b is None:
        return {"strategy": STRATEGY_ID, "as_of": None, "signal_day": None, "next_rebalance": nxt,
                "previous_as_of": None, "items": [], "left": [], "pool_n": 0, "data_note_tr": NO_DATA_TR}  # fmt: skip
    cur, prev = b.current, b.previous
    items, left = compare(cur.tickers, prev.tickers if prev else None)
    weight = round(1 / len(cur.tickers), 4)
    return {
        "strategy": STRATEGY_ID,
        "as_of": cur.as_of,
        "signal_day": cur.signal_day,
        "next_rebalance": nxt,
        "previous_as_of": prev.as_of if prev else None,
        "items": [{"ticker": t, "name": names.get(t, t), "weight": weight, "status": s} for t, s in items],
        "left": [{"ticker": t, "name": names.get(t, t)} for t in left],
        "pool_n": cur.pool_n,
        "data_note_tr": THIN_TR.format(n=cur.priced_n, best=b.best_priced_n) if b.thin else None,
    }


async def month_basket(conn: Conn, now: datetime) -> dict[str, Any]:
    today = bist.istanbul_date(now)
    hit = _cache.get(today)
    if hit is not None and time.monotonic() - hit[0] < CACHE_TTL_S:
        return hit[1]
    baskets = latest_baskets(await load_stocks(conn, today), today, MLV_N)
    picks = [] if baskets is None else [baskets.current, baskets.previous]
    tickers = [t for p in picks if p is not None for t in p.tickers]
    names = {str(r["ticker"]): str(r["name"]) for r in await fetch_all(conn, NAMES_SQL, (tickers,))} if tickers else {}
    doc = document(baskets, names, today)
    _cache.clear()
    _cache[today] = (time.monotonic(), doc)
    return doc
