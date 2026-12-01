"""The monthly MLV basket (docs/proje/faktor-stratejileri.md, MLV-N10-L200): the selection shared by the backtest
script and the live list, and the month-to-month comparison the panel shows (new / kept / left)."""

from __future__ import annotations

import math
from datetime import date, timedelta

import pytest

from kaptan.portfolio_model import mlv
from kaptan.portfolio_model.basket import compare, month_end_days, previous_months

START = date(2024, 1, 1)


def _days(n: int) -> list[date]:
    out, d = [], START
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


def _stock(n: int, drift: float, wiggle: float, turnover: float) -> mlv.Stock:
    """A price path: steady drift plus an alternating wiggle (the wiggle is its volatility)."""
    days = _days(n)
    close = [100 * math.exp(drift * k) * (1 + (wiggle if k % 2 else -wiggle)) for k in range(n)]
    return mlv.Stock(days, close, [c * 1.01 for c in close], [c * 0.99 for c in close], [turnover] * n)


N = 300
DAYS = _days(N)


def test_the_frozen_variant_is_momentum_plus_low_volatility_ten_stocks_top_200() -> None:
    assert (mlv.MLV_N, mlv.MLV_LIQ, mlv.STRATEGY_ID) == (10, 200, "MLV-N10-L200")
    assert (mlv.HISTORY, mlv.MIN_RETURNS, mlv.SKIP, mlv.LIQ_WINDOW, mlv.COVERAGE) == (252, 200, 21, 60, 0.90)


def test_a_stock_without_252_sessions_of_history_has_no_signal() -> None:
    s = _stock(N, 0.001, 0.01, 1e6)
    assert mlv.features(s, mlv.HISTORY - 1) is None
    assert mlv.features(s, mlv.HISTORY) is not None


def test_features_use_closes_up_to_the_signal_session_only() -> None:
    s = _stock(N, 0.001, 0.01, 1e6)
    i = N - 2
    f = mlv.features(s, i)
    assert f is not None
    assert f.mom12 == pytest.approx(s.close[i - 21] / s.close[i - 252] - 1)
    later = mlv.Stock(s.dates, [*s.close[: i + 1], 1e9], s.high, s.low, s.turnover)
    assert mlv.features(later, i) == f  # a later close changes nothing


def test_the_pool_keeps_the_most_liquid_and_needs_a_price_on_both_days() -> None:
    stocks = {f"T{k:02d}": _stock(N, 0.001, 0.01, 1e6 * (k + 1)) for k in range(5)}
    pool = mlv.liquid_pool(stocks, DAYS[-2], DAYS[-1], liq_top=3)
    assert set(pool) == {"T04", "T03", "T02"}
    gone = _stock(N - 1, 0.001, 0.01, 1e9)  # no price on the trade day
    assert mlv.liquid_pool({"GONE": gone}, DAYS[-2], DAYS[-1], liq_top=3) == {}


def test_mlv_ranks_momentum_and_calm_together() -> None:
    stocks = {
        "CALMUP": _stock(N, 0.003, 0.001, 1e6),  # rising and calm: first
        "WILDUP": _stock(N, 0.003, 0.05, 1e6),  # rising but wild
        "CALMDN": _stock(N, -0.003, 0.001, 1e6),  # calm but falling
        "WILDDN": _stock(N, -0.003, 0.05, 1e6),  # falling and wild: last
    }
    chosen = mlv.select_mlv(stocks, DAYS[-2], DAYS[-1], n=4, liq_top=200)
    assert chosen[0] == "CALMUP" and chosen[-1] == "WILDDN"
    assert mlv.select_mlv(stocks, DAYS[-2], DAYS[-1], n=1) == ["CALMUP"]


def test_pct_rank_breaks_ties_by_ticker() -> None:
    assert mlv.pct_rank({"B": 1.0, "A": 1.0, "C": 0.0}) == {"C": 0.0, "A": 0.5, "B": 1.0}


def test_adjustment_factors_apply_to_closes_before_the_ex_date() -> None:
    days = [date(2024, 1, d) for d in (1, 2, 3)]
    assert mlv.adjust_factors([(date(2024, 1, 2), 0.5)], days) == [0.5, 1.0, 1.0]


def test_the_rebalance_day_is_the_last_well_covered_session_of_the_month() -> None:
    counts = {date(2026, 11, 23): 616, date(2026, 11, 24): 616, date(2026, 11, 25): 239, date(2026, 12, 1): 10}
    days = month_end_days(counts)
    assert days[(2026, 11)] == date(2026, 11, 24)  # the 25th has < 90 % of the month's best count
    assert days[(2026, 12)] == date(2026, 12, 1)
    assert previous_months(days, date(2026, 12, 1)) == [date(2026, 11, 24)]


def test_compare_says_what_is_new_kept_and_left() -> None:
    items, left = compare(["A", "B", "C"], ["B", "D"])
    assert items == [("A", "new"), ("B", "kept"), ("C", "new")]
    assert left == ["D"]
    first, gone = compare(["A"], None)
    assert first == [("A", "new")] and gone == []


def test_latest_baskets_uses_the_ended_months_and_compares_them() -> None:
    from kaptan.portfolio_model.basket import latest_baskets

    stocks = {f"S{k:02d}": _stock(N, 0.0005 * k, 0.002 * (12 - k), 1e6) for k in range(12)}
    last = DAYS[-1]
    today = date(last.year + (last.month == 12), last.month % 12 + 1, 3)  # early next month
    got = latest_baskets(stocks, today, n=3)
    assert got is not None
    assert got.current.as_of == last  # the ended month's last full session
    assert got.current.signal_day == DAYS[-2]
    assert len(got.current.tickers) == 3 and got.current.pool_n == 12
    assert got.previous is not None and got.previous.as_of < got.current.as_of
    assert not got.thin
    # inside the month the list is still last month's
    assert latest_baskets(stocks, last, n=3).current.as_of < last  # type: ignore[union-attr]


def test_no_basket_without_enough_history() -> None:
    from kaptan.portfolio_model.basket import latest_baskets

    assert latest_baskets({"A": _stock(100, 0.001, 0.01, 1e6)}, date(2030, 1, 1)) is None
    assert latest_baskets({}, date(2030, 1, 1)) is None
