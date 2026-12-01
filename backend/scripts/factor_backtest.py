"""Classic long-only factor portfolios on BIST (docs/proje/faktor-stratejileri.md). Read-only, reproducible.

    uv run python scripts/factor_backtest.py export --out DIR                     # read-only \\copy (docker psql)
    uv run python scripts/factor_backtest.py select --data DIR --out DIR          # 2022-01..2024-12 only
    uv run python scripts/factor_backtest.py oos --data DIR --frozen FILE --out DIR   # the frozen 1-2 variants, once

Protocol (the doc records it, and this file's SHA-256, before any 2025+ number is computed):

- month-end rebalance (last session whose priced-company count is >= 90 % of the month's maximum); the signal uses
  closes up to the session before, the trade is at the rebalance close; equal weight, long only, buy and hold within
  the month. Universe: priced on both days, >= 252 own sessions of history, top 100/200 by the median TL turnover of
  the last 60 sessions.
- 5 families (MOM12, MOM6, REV1, LVOL, MLV) x N {10, 20} x liquidity {100, 200} = 20 variants.
- cost per traded weight = the repo's event_cost (BASE / SENSITIVITY) round trip / 2 per side, floor 0.30 % round trip.
- selection (2022-01..2024-12, base costs): CAGR - XU100 CAGR >= 5 pp, sensitivity CAGR > XU100 CAGR, max drawdown
  >= -40 %, Sharpe vs money market > 0; best Sharpe first, best Sharpe of another family second.
- the select phase loads no row dated >= 2025-01-01 (tripwire).
"""

from __future__ import annotations

import argparse
import bisect
import csv
import hashlib
import itertools
import json
import math
import random
import statistics
import subprocess
import sys
from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Final

from kaptan.evalreports.holdout import BASE, SENSITIVITY, event_cost
from kaptan.evidence.inference import two_sided_p
from kaptan.sizing.costs import HLC
from kaptan.sizing.params import DEFAULT_SIZING, SizingParams

SEAL_DAY: Final = date(2025, 1, 1)
SELECT_MONTHS: Final = ((2022, 1), (2024, 12))  # rebalance months: first buy .. last rebalance
OOS_MONTHS: Final = ((2024, 12), (2026, 11))
COVERAGE: Final = 0.90
HISTORY: Final = 252
MIN_RETURNS: Final = 200
SKIP: Final = 21
LIQ_WINDOW: Final = 60
ADV_WINDOW: Final = 20
COST_BARS: Final = 21
FAMILIES: Final = ("MOM12", "MOM6", "REV1", "LVOL", "MLV")
NS: Final = (10, 20)
LIQS: Final = (100, 200)
EXCESS_MIN: Final = 0.05
MAXDD_MIN: Final = -0.40
BOOT_REPS: Final = 10_000
BOOT_BLOCK: Final = 3
SEED: Final = 429
FLOOR_SIDE: Final = float(DEFAULT_SIZING.floor_round_trip) / 2

#: TCMB one-week repo (policy) rate, % per year, effective from the date (tcmb.gov.tr, read 2026-12-01).
POLICY_RATE: Final = (
    (date(2021, 12, 17), 14.00),
    (date(2022, 8, 19), 13.00),
    (date(2022, 9, 23), 12.00),
    (date(2022, 10, 21), 10.50),
    (date(2022, 11, 25), 9.00),
    (date(2023, 2, 24), 8.50),
    (date(2023, 6, 23), 15.00),
    (date(2023, 7, 21), 17.50),
    (date(2023, 8, 25), 25.00),
    (date(2023, 9, 22), 30.00),
    (date(2023, 10, 27), 35.00),
    (date(2023, 11, 24), 40.00),
    (date(2023, 12, 22), 42.50),
    (date(2024, 1, 26), 45.00),
    (date(2024, 3, 22), 50.00),
    (date(2024, 12, 27), 47.50),
    (date(2025, 1, 24), 45.00),
    (date(2025, 3, 7), 42.50),
    (date(2025, 4, 18), 46.00),
    (date(2025, 7, 25), 43.00),
    (date(2025, 9, 12), 40.50),
    (date(2025, 10, 24), 39.50),
    (date(2025, 12, 12), 38.00),
    (date(2026, 1, 23), 37.00),
    (date(2026, 10, 23), 36.00),
)

#: TÜİK CPI, monthly % change (TCMB consumer prices page, read 2026-12-01). Nov 2026 not yet published.
CPI_MONTHLY: Final = {
    (2022, 1): 11.10, (2022, 2): 4.81, (2022, 3): 5.46, (2022, 4): 7.25, (2022, 5): 2.98, (2022, 6): 4.95,
    (2022, 7): 2.37, (2022, 8): 1.46, (2022, 9): 3.08, (2022, 10): 3.54, (2022, 11): 2.88, (2022, 12): 1.18,
    (2023, 1): 6.65, (2023, 2): 3.15, (2023, 3): 2.29, (2023, 4): 2.39, (2023, 5): 0.04, (2023, 6): 3.92,
    (2023, 7): 9.49, (2023, 8): 9.09, (2023, 9): 4.75, (2023, 10): 3.43, (2023, 11): 3.28, (2023, 12): 2.93,
    (2024, 1): 6.70, (2024, 2): 4.53, (2024, 3): 3.16, (2024, 4): 3.18, (2024, 5): 3.37, (2024, 6): 1.64,
    (2024, 7): 3.23, (2024, 8): 2.47, (2024, 9): 2.97, (2024, 10): 2.88, (2024, 11): 2.24, (2024, 12): 1.03,
    (2025, 1): 5.03, (2025, 2): 2.27, (2025, 3): 2.46, (2025, 4): 3.00, (2025, 5): 1.53, (2025, 6): 1.37,
    (2025, 7): 2.06, (2025, 8): 2.04, (2025, 9): 3.23, (2025, 10): 2.55, (2025, 11): 0.87, (2025, 12): 0.89,
    (2026, 1): 4.84, (2026, 2): 2.96, (2026, 3): 1.94, (2026, 4): 4.18, (2026, 5): 1.71, (2026, 6): 0.99,
    (2026, 7): 1.78, (2026, 8): 1.84, (2026, 9): 1.84, (2026, 10): 2.58,
}  # fmt: skip

EXPORTS: Final = {
    "prices_raw.csv": (
        "select ticker, d, high, low, close, volume, turnover_try from core.prices_daily "
        "where source='isyatirim' and price_basis='raw'"
    ),
    "xu100.csv": "select d, close from core.prices_daily where source='yfinance' and ticker='XU100'",
    "actions.csv": "select ticker, ex_date, kind, factor from core.corporate_actions",
}


# ── data ──────────────────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Stock:
    dates: list[date]
    close: list[float]  # adjusted
    high: list[float | None]  # adjusted
    low: list[float | None]
    turnover: list[float | None]  # raw TL


def _opt(s: str) -> float | None:
    return float(s) if s else None


def _factors(acts: list[tuple[date, float]], dates: list[date]) -> list[float]:
    """core.prices_daily_adj: product of the factors with ex_date > d."""
    acts = sorted(acts)
    out, f, j = [1.0] * len(dates), 1.0, len(acts)
    for i in range(len(dates) - 1, -1, -1):
        while j > 0 and acts[j - 1][0] > dates[i]:
            j -= 1
            f *= acts[j][1]
        out[i] = f
    return out


class Data:
    def __init__(self, folder: Path, until: date | None) -> None:
        self.until = until
        rows: dict[str, list[tuple[date, float | None, float | None, float, float | None]]] = defaultdict(list)
        with (folder / "prices_raw.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                d = date.fromisoformat(r["d"])
                if until is not None and d >= until:
                    continue
                vol, to, close = _opt(r["volume"]), _opt(r["turnover_try"]), float(r["close"])
                turnover = to if to is not None else (close * vol if vol is not None else None)
                rows[r["ticker"]].append((d, _opt(r["high"]), _opt(r["low"]), close, turnover))
        acts: dict[str, list[tuple[date, float]]] = defaultdict(list)
        with (folder / "actions.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                ex = date.fromisoformat(r["ex_date"])
                if until is None or ex < until:
                    acts[r["ticker"]].append((ex, float(r["factor"])))
        self.stocks: dict[str, Stock] = {}
        for t, rs in rows.items():
            rs.sort()
            ds = [x[0] for x in rs]
            fs = _factors(acts.get(t, []), ds)
            self.stocks[t] = Stock(
                ds,
                [x[3] * k for x, k in zip(rs, fs, strict=True)],
                [None if x[1] is None else x[1] * k for x, k in zip(rs, fs, strict=True)],
                [None if x[2] is None else x[2] * k for x, k in zip(rs, fs, strict=True)],
                [x[4] for x in rs],
            )
        self.xu100: dict[date, float] = {}
        with (folder / "xu100.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                d = date.fromisoformat(r["d"])
                if until is None or d < until:
                    self.xu100[d] = float(r["close"])
        self.xu_dates = sorted(self.xu100)
        count: dict[date, int] = defaultdict(int)
        for s in self.stocks.values():
            for d in s.dates:
                count[d] += 1
        self.count = dict(count)
        self.calendar = sorted(count)
        self._tripwire()

    def _tripwire(self) -> None:
        if self.until is None:
            return
        last = max([*self.calendar, *self.xu_dates])
        if last >= self.until:
            raise RuntimeError(f"tripwire: a row dated {last} reached a phase sealed at {self.until}")

    def rebalance_days(self, first: tuple[int, int], last: tuple[int, int]) -> list[date]:
        by_month: dict[tuple[int, int], list[date]] = defaultdict(list)
        for d in self.calendar:
            by_month[(d.year, d.month)].append(d)
        out = []
        for ym in sorted(by_month):
            if first <= ym <= last:
                ds = by_month[ym]
                top = max(self.count[d] for d in ds)
                out.append(max(d for d in ds if self.count[d] >= COVERAGE * top))
        return out

    def prev_session(self, d: date) -> date:
        return self.calendar[bisect.bisect_left(self.calendar, d) - 1]

    def xu_at(self, d: date) -> float:
        return self.xu100[self.xu_dates[bisect.bisect_right(self.xu_dates, d) - 1]]


def idx_on(s: Stock, d: date) -> int | None:
    i = bisect.bisect_left(s.dates, d)
    return i if i < len(s.dates) and s.dates[i] == d else None


def close_at_or_before(s: Stock, d: date) -> float:
    return s.close[bisect.bisect_right(s.dates, d) - 1]


# ── signals (closes up to the signal session only) ────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Feats:
    mom12: float
    mom6: float
    rev1: float
    vol: float
    liq: float


def features(s: Stock, i: int) -> Feats | None:
    """i = index of the signal session in the stock's own rows."""
    if i < HISTORY:
        return None
    c = s.close
    rets = [c[k] / c[k - 1] - 1 for k in range(i - HISTORY + 1, i + 1) if c[k - 1] > 0]
    liq = [x for x in s.turnover[i - LIQ_WINDOW + 1 : i + 1] if x is not None]
    if len(rets) < MIN_RETURNS or len(liq) * 2 < LIQ_WINDOW or min(c[i - HISTORY], c[i - SKIP], c[i - 126]) <= 0:
        return None
    return Feats(
        mom12=c[i - SKIP] / c[i - HISTORY] - 1,
        mom6=c[i - SKIP] / c[i - 126] - 1,
        rev1=c[i] / c[i - SKIP] - 1,
        vol=statistics.stdev(rets),
        liq=statistics.median(liq),
    )


def universe(data: Data, r: date, liq_top: int) -> dict[str, Feats]:
    """Liquid, tradable-at-r stocks with features at the session before r."""
    sig = data.prev_session(r)
    pool: dict[str, Feats] = {}
    for t, s in data.stocks.items():
        i = idx_on(s, sig)
        if i is None or idx_on(s, r) is None:
            continue
        f = features(s, i)
        if f is not None:
            pool[t] = f
    keep = sorted(pool, key=lambda t: (-pool[t].liq, t))[:liq_top]
    return {t: pool[t] for t in keep}


def _pct_rank(vals: dict[str, float]) -> dict[str, float]:
    order = sorted(vals, key=lambda t: (vals[t], t))
    n = max(len(order) - 1, 1)
    return {t: k / n for k, t in enumerate(order)}


SCORES: Final[dict[str, Callable[[dict[str, Feats]], dict[str, float]]]] = {
    "MOM12": lambda u: {t: f.mom12 for t, f in u.items()},
    "MOM6": lambda u: {t: f.mom6 for t, f in u.items()},
    "REV1": lambda u: {t: -f.rev1 for t, f in u.items()},
    "LVOL": lambda u: {t: -f.vol for t, f in u.items()},
    "MLV": lambda u: _combo(u),
}


def _combo(u: dict[str, Feats]) -> dict[str, float]:
    mom = _pct_rank({t: f.mom12 for t, f in u.items()})
    low = _pct_rank({t: -f.vol for t, f in u.items()})
    return {t: mom[t] + low[t] for t in u}


def pick(family: str, u: dict[str, Feats], n: int) -> list[str]:
    score = SCORES[family](u)
    return sorted(score, key=lambda t: (-score[t], t))[:n]


# ── costs (the repo's model) ──────────────────────────────────────────────────────────────────────


def side_cost(data: Data, t: str, r: date, params: SizingParams) -> float:
    s = data.stocks[t]
    j = bisect.bisect_left(s.dates, r)
    lo = data.calendar[max(bisect.bisect_left(data.calendar, r) - ADV_WINDOW, 0)]
    adv_rows = [s.turnover[k] for k in range(bisect.bisect_left(s.dates, lo), j)]
    adv = None if len(adv_rows) * 2 < ADV_WINDOW else Decimal(str(sum(x or 0.0 for x in adv_rows) / ADV_WINDOW))
    bars = [HLC(s.high[k], s.low[k], s.close[k]) for k in range(max(j - COST_BARS, 0), j)]
    rt = event_cost(bars, adv, params)
    return FLOOR_SIDE if rt is None else rt / 2


# ── portfolio ─────────────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Variant:
    family: str
    n: int
    liq: int

    @property
    def vid(self) -> str:
        return f"{self.family}-N{self.n}-L{self.liq}"


def grid() -> list[Variant]:
    return [Variant(f, n, liq) for f in FAMILIES for n in NS for liq in LIQS]


def month_return(data: Data, t: str, a: date, b: date) -> float:
    s = data.stocks[t]
    return close_at_or_before(s, b) / close_at_or_before(s, a) - 1


def simulate(data: Data, v: Variant, days: list[date]) -> dict[str, Any]:
    """Monthly net returns under BASE and SENSITIVITY costs, gross returns, turnover and the liquid-pool EW mean."""
    weights: dict[str, float] = {}
    net: dict[str, list[float]] = {"base": [], "sens": []}
    gross, turnover, pool_ew, holdings = [], [], [], []
    for a, b in itertools.pairwise(days):
        u = universe(data, a, v.liq)
        chosen = pick(v.family, u, v.n)
        target = {t: 1 / len(chosen) for t in chosen}
        trades = {t: abs(target.get(t, 0.0) - weights.get(t, 0.0)) for t in set(target) | set(weights)}
        costs = {
            k: sum(w * side_cost(data, t, a, p) for t, w in trades.items() if w > 0)
            for k, p in (("base", BASE), ("sens", SENSITIVITY))
        }
        if weights:
            turnover.append(sum(trades.values()) / 2)
        rets = {t: month_return(data, t, a, b) for t in chosen}
        g = sum(target[t] * rets[t] for t in chosen)
        gross.append(g)
        for k in net:
            net[k].append((1 - costs[k]) * (1 + g) - 1)
        weights = {t: target[t] * (1 + rets[t]) / (1 + g) for t in chosen}
        pool_ew.append(statistics.fmean(month_return(data, t, a, b) for t in u))
        holdings.append({"rebalance": a.isoformat(), "tickers": chosen, "pool": len(u)})
    return {"net": net, "gross": gross, "turnover": turnover, "pool_ew": pool_ew, "holdings": holdings}


# ── benchmarks and metrics ────────────────────────────────────────────────────────────────────────


def mm_return(a: date, b: date) -> float:
    g, d = 1.0, a + timedelta(days=1)
    starts = [x[0] for x in POLICY_RATE]
    while d <= b:
        g *= 1 + POLICY_RATE[bisect.bisect_right(starts, d) - 1][1] / 100 / 365
        d += timedelta(days=1)
    return g - 1


def benchmarks(data: Data, days: list[date]) -> dict[str, list[Any]]:
    pairs = list(itertools.pairwise(days))
    return {
        "xu100": [data.xu_at(b) / data.xu_at(a) - 1 for a, b in pairs],
        "mm": [mm_return(a, b) for a, b in pairs],
        "cpi": [CPI_MONTHLY.get((b.year, b.month)) for _a, b in pairs],
    }


def growth(rs: Sequence[float]) -> float:
    return math.prod(1 + r for r in rs)


def cagr(rs: Sequence[float], days: list[date]) -> float:
    return growth(rs) ** (365.25 / (days[-1] - days[0]).days) - 1


def max_dd(rs: Sequence[float]) -> float:
    peak, eq, worst = 1.0, 1.0, 0.0
    for r in rs:
        eq *= 1 + r
        peak = max(peak, eq)
        worst = min(worst, eq / peak - 1)
    return worst


def block_boot(xs: Sequence[float], seed: int = SEED) -> tuple[float, float]:
    """Circular block bootstrap of the annualised mean; 5th and 95th percentiles."""
    rng = random.Random(seed)  # noqa: S311 - statistics, not security
    n, means = len(xs), []
    for _ in range(BOOT_REPS):
        sample: list[float] = []
        while len(sample) < n:
            start = rng.randrange(n)
            sample.extend(xs[(start + k) % n] for k in range(BOOT_BLOCK))
        means.append(statistics.fmean(sample[:n]) * 12)
    means.sort()
    return means[int(0.05 * BOOT_REPS)], means[int(0.95 * BOOT_REPS) - 1]


def metrics(rs: list[float], bench: dict[str, list[Any]], days: list[date], boot: bool) -> dict[str, Any]:
    xu, mm = bench["xu100"], bench["mm"]
    ex_mm = [r - m for r, m in zip(rs, mm, strict=True)]
    ex_xu = [r - x for r, x in zip(rs, xu, strict=True)]
    sd_xu = statistics.stdev(ex_xu)
    t = statistics.fmean(ex_xu) / (sd_xu / math.sqrt(len(ex_xu)))
    real = [(1 + r) / (1 + c / 100) - 1 for r, c in zip(rs, bench["cpi"], strict=True) if c is not None]
    out = {
        "months": len(rs),
        "total": growth(rs) - 1,
        "cagr": cagr(rs, days),
        "cagr_minus_xu100": cagr(rs, days) - cagr(xu, days),
        "cagr_minus_mm": cagr(rs, days) - cagr(mm, days),
        "vol": statistics.stdev(rs) * math.sqrt(12),
        "sharpe_mm": statistics.fmean(ex_mm) / statistics.stdev(ex_mm) * math.sqrt(12),
        "max_dd": max_dd(rs),
        "hit_vs_xu100": sum(e > 0 for e in ex_xu) / len(ex_xu),
        "mean_excess_xu100_ann": statistics.fmean(ex_xu) * 12,
        "t_excess_xu100": t,
        "p_excess_xu100_normal": two_sided_p(t),
        "real_total_to_last_cpi": growth(real) - 1,
        "real_months": len(real),
    }
    if boot:
        out["boot90_excess_xu100_ann"] = block_boot(ex_xu)
    return out


def bench_metrics(bench: dict[str, list[Any]], days: list[date]) -> dict[str, Any]:
    out = {}
    for k in ("xu100", "mm"):
        rs = bench[k]
        real = [(1 + r) / (1 + c / 100) - 1 for r, c in zip(rs, bench["cpi"], strict=True) if c is not None]
        out[k] = {
            "total": growth(rs) - 1,
            "cagr": cagr(rs, days),
            "vol": statistics.stdev(rs) * math.sqrt(12),
            "max_dd": max_dd(rs),
            "real_total_to_last_cpi": growth(real) - 1,
        }
    cpi = [c for c in bench["cpi"] if c is not None]
    out["cpi_total"] = growth([c / 100 for c in cpi]) - 1
    out["cpi_months"] = len(cpi)
    return out


def evaluate(data: Data, v: Variant, days: list[date], bench: dict[str, list[Any]], boot: bool) -> dict[str, Any]:
    sim = simulate(data, v, days)
    base = metrics(sim["net"]["base"], bench, days, boot)
    return {
        "vid": v.vid,
        "family": v.family,
        "n": v.n,
        "liq": v.liq,
        "base": base,
        "sens_cagr": cagr(sim["net"]["sens"], days),
        "gross_cagr": cagr(sim["gross"], days),
        "pool_ew_cagr": cagr(sim["pool_ew"], days),
        "avg_turnover": statistics.fmean(sim["turnover"]),
        "monthly": {
            "base": sim["net"]["base"],
            "xu100": bench["xu100"],
            "mm": bench["mm"],
            "pool_ew": sim["pool_ew"],
        },
        "holdings": sim["holdings"],
    }


# ── phases ────────────────────────────────────────────────────────────────────────────────────────


def eligible(row: dict[str, Any], xu_cagr: float) -> bool:
    b = row["base"]
    return (
        b["cagr_minus_xu100"] >= EXCESS_MIN
        and row["sens_cagr"] > xu_cagr
        and b["max_dd"] >= MAXDD_MIN
        and b["sharpe_mm"] > 0
    )


def choose(rows: list[dict[str, Any]], xu_cagr: float) -> list[str]:
    ok = sorted((r for r in rows if eligible(r, xu_cagr)), key=lambda r: -r["base"]["sharpe_mm"])
    if not ok:
        return []
    first = ok[0]
    second = next((r for r in ok if r["family"] != first["family"]), None)
    return [first["vid"]] + ([second["vid"]] if second else [])


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _dump(path: Path, obj: Any) -> None:
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1, default=str), encoding="utf-8")


def select(folder: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    data = Data(folder, until=SEAL_DAY)
    days = data.rebalance_days(*SELECT_MONTHS)
    bench = benchmarks(data, days)
    rows = [evaluate(data, v, days, bench, boot=True) for v in grid()]
    xu_cagr = cagr(bench["xu100"], days)
    chosen = choose(rows, xu_cagr)
    meta = {
        "phase": "select",
        "script_sha256": _sha(Path(__file__)),
        "rebalance_days": [d.isoformat() for d in days],
        "variants": len(rows),
        "benchmarks": bench_metrics(bench, days),
        "chosen": chosen,
        "fallback_info_only": None if chosen else max(rows, key=lambda r: r["base"]["sharpe_mm"])["vid"],
    }
    _dump(out / "selection_results.json", {"meta": meta, "rows": rows})
    frozen = {
        "chosen": chosen,
        "fallback_info_only": meta["fallback_info_only"],
        "script_sha256": meta["script_sha256"],
    }
    _dump(out / "frozen.json", frozen)
    print(json.dumps({k: meta[k] for k in ("script_sha256", "chosen", "fallback_info_only")}, ensure_ascii=False))
    print("frozen.json sha256:", _sha(out / "frozen.json"))


def oos(folder: Path, frozen_path: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    frozen = json.loads(frozen_path.read_text(encoding="utf-8"))
    vids = frozen["chosen"] or [frozen["fallback_info_only"]]
    by_id = {v.vid: v for v in grid()}
    data = Data(folder, until=None)
    days = data.rebalance_days(*OOS_MONTHS)
    bench = benchmarks(data, days)
    rows = [evaluate(data, by_id[vid], days, bench, boot=True) for vid in vids]
    meta = {
        "phase": "oos",
        "script_sha256": _sha(Path(__file__)),
        "frozen_sha256": _sha(frozen_path),
        "info_only": not frozen["chosen"],
        "rebalance_days": [d.isoformat() for d in days],
        "benchmarks": bench_metrics(bench, days),
    }
    _dump(out / "oos_results.json", {"meta": meta, "rows": rows})
    print(json.dumps({k: meta[k] for k in ("script_sha256", "frozen_sha256", "info_only")}, ensure_ascii=False))


def export(out: Path) -> None:
    """Read-only \\copy from the live database (no write)."""
    out.mkdir(parents=True, exist_ok=True)
    for name, sql in EXPORTS.items():
        cmd = ["docker", "exec", "kaptan-stack-postgres-1", "psql", "-U", "kaptan_owner", "-d", "kaptan"]
        cmd += ["-v", "ON_ERROR_STOP=1", "-c", f"\\copy ({sql}) to stdout with csv header"]
        with (out / name).open("wb") as f:
            subprocess.run(cmd, stdout=f, check=True)


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("export").add_argument("--out", type=Path, required=True)
    s = sub.add_parser("select")
    s.add_argument("--data", type=Path, required=True)
    s.add_argument("--out", type=Path, required=True)
    o = sub.add_parser("oos")
    o.add_argument("--data", type=Path, required=True)
    o.add_argument("--frozen", type=Path, required=True)
    o.add_argument("--out", type=Path, required=True)
    a = p.parse_args(argv)
    if a.cmd == "export":
        export(a.out)
    elif a.cmd == "select":
        select(a.data, a.out)
    else:
        oos(a.data, a.frozen, a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
