"""Broad pre-2025 signal search (docs/proje/E5-genis-arama.md). Read-only, holdout-safe, reproducible.

    uv run python scripts/e5_search.py export --out DIR      # read-only \\copy of pre-2025 rows (docker psql)
    uv run python scripts/e5_search.py list   --data DIR     # the variant registry, no return is computed
    uv run python scripts/e5_search.py run    --data DIR --out DIR [--workers N]

Protocol (frozen before any return was computed; the doc records this file's SHA-256):

- discovery = notices published 2022-01-01 .. 2023-12-31 (Istanbul), as_of 2024-01-01: every CAR window and every
  price used closed in 2022-2023; confirmation = 2024, as_of 2025-01-01. Nothing dated >= 2025-01-01 is loaded:
  the export filters on it and `load` refuses a row that is not (tripwires).
- the metric is the holdout's own: `kaptan.evidence.study.study` with car_model="beta_only", 10-session clustering,
  CAR_net = CAR - round_trip_used (`event_cost`, base and sensitivity), BMP-KP t with Kolari-Pynnonen r (seed 429),
  computed with `kaptan.evalreports.holdout.type_report`; nothing of the return/cost/t math is re-implemented. The only
  ports are the SQL reads (adjusted series, ADV20, excluded days), done on the exported rows exactly as the SQL does.
- long gate (discovery): n >= 30, base mean CAR_net > 0, base BMP-KP t >= 2.0, sensitivity mean CAR_net > 0 and
  Benjamini-Hochberg q <= 0.05 of the two-sided base p over ALL variants (a variant without a t counts as p = 1);
  Holm is reported beside it. Confirmation (2024 alone, same rule, no re-tuning): base mean CAR_net > 0,
  BMP-KP t >= 2.0, n >= 10.
- avoid gate (reported only, the user cannot short): gross CAR (cost 0) with the same t; discovery n >= 30, mean < 0,
  t <= -2.0, BH q <= 0.05 over all variants; confirmation mean < 0, t <= -2.0, n >= 10.
"""

from __future__ import annotations

import argparse
import bisect
import csv
import hashlib
import json
import statistics
import subprocess
import sys
import time as _time
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Final

from kaptan.evalreports.holdout import (
    BASE,
    SENSITIVITY,
    Outcome,
    event_cost,
    mean_pairwise_corr,
    residual_series,
    scenario,
    type_report,
)
from kaptan.evidence.inference import benjamini_hochberg, holm, two_sided_p
from kaptan.evidence.params import EARLY_CUTOFF, EXCLUDED_ACTION_KINDS, LATE_CUTOFF
from kaptan.evidence.sessions import entry_session, event_session
from kaptan.evidence.study import Bar, PastEvent, Series, estimation_days, study
from kaptan.prices.calendar import IST, CalendarRangeError, add_sessions, is_trading_day, prev_session
from kaptan.sizing.costs import HLC
from kaptan.sizing.params import DEFAULT_SIZING

csv.field_size_limit(2**31 - 1)  # E1 tables can be long

SEAL: Final = datetime(2025, 1, 1, tzinfo=IST)
SEAL_DAY: Final = date(2025, 1, 1)
PERIODS: Final = {
    "disc": (datetime(2022, 1, 1, tzinfo=IST), datetime(2024, 1, 1, tzinfo=IST)),
    "conf": (datetime(2024, 1, 1, tzinfo=IST), SEAL),
}
CAR_MODEL: Final = "beta_only"
N_MIN_DISC: Final = 30
N_MIN_CONF: Final = 10
T_MIN: Final = 2.0
Q_MAX: Final = 0.05
SUBJECT_MIN_NOTICES: Final = 100  # discovery notices with a priced ticker, counted before any return
REACTION_MOVE: Final = 0.05  # |raw close-to-close return of t0| for the reaction family
UNIV_ADV_MEDIAN_MIN: Final = Decimal(50_000_000)  # U2 of kaptan.reference.rules
UNIV_FF_MCAP_MIN: Final = Decimal(1_500_000_000)  # U4
HOLDER_PCT: Final = 10.0
LOOKBACK_COMBO: Final = 20
LOOKBACK_FIRST: Final = 120
ODA_GENERIC: Final = "Özel Durum Açıklaması (Genel)"
BUYBACK_SUBJECT: Final = "Payların Geri Alınmasına İlişkin Bildirim"
CIRCUIT_BREAKER: Final = "Pay Bazında Devre Kesici Bildirimi"
E_CODES: Final = ("E1", "E2", "E3", "E4")
PRIMARY_H: Final = {"E1": 20, "E2": 20, "E3": 5, "E4": 5, "ODA": 5}

EXPORTS: Final = {
    "disclosures.csv": (
        "select disclosure_index, primary_ticker, disclosure_class, subject, reason, is_noise, subject_route, "
        "classification->>'event_type' as cls_event_type, published_at, available_at, parsed->>'status' as "
        "parsed_status, parsed->>'direction' as parsed_direction, case when subject_route in ('E1','E2') then "
        "parsed::text end as parsed_json from core.disclosures where origin='kap' and primary_ticker is not null "
        "and published_at >= timestamptz '2022-01-01 00:00:00+03' "
        "and published_at < timestamptz '2025-01-01 00:00:00+03'"
    ),
    "prices_raw.csv": (
        "select ticker, d, open, high, low, close, volume, turnover_try, mcap_try, free_float_mcap_try "
        "from core.prices_daily where source='isyatirim' and price_basis='raw' and d < date '2025-01-01'"
    ),
    "xu100.csv": "select d, open, close from core.prices_daily where source='yfinance' and ticker='XU100' "
    "and d < date '2025-01-01'",
    "actions.csv": "select ticker, ex_date, kind, factor from core.corporate_actions where ex_date < date '2025-01-01'",
    "ticker_history.csv": "select old_ticker, new_ticker from core.ticker_history",
}


# ── data ──────────────────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Notice:
    idx: int
    ticker: str
    cls: str
    subject: str
    reason: str
    is_noise: bool
    route: str
    cls_type: str | None
    published_at: datetime
    available_at: datetime
    parsed_status: str | None
    direction: str | None
    parsed: Mapping[str, Any] | None


@dataclass(frozen=True, slots=True)
class Raw:
    open: Decimal | None
    high: Decimal | None
    low: Decimal | None
    close: Decimal
    volume: Decimal | None
    turnover: Decimal | None
    mcap: Decimal | None
    ff_mcap: Decimal | None


def _dec(s: str) -> Decimal | None:
    return Decimal(s) if s not in ("", None) else None


def _ts(s: str) -> datetime:
    out = datetime.fromisoformat(s)
    if out.tzinfo is None:
        raise ValueError(f"naive timestamp {s!r}")
    return out


class Data:
    """Every pre-2025 row the search reads, with the SQL reads of the holdout ported onto them."""

    def __init__(self, folder: Path) -> None:
        self.notices = self._notices(folder / "disclosures.csv")
        self.raw: dict[str, dict[date, Raw]] = defaultdict(dict)
        with (folder / "prices_raw.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                d = date.fromisoformat(r["d"])
                if d >= SEAL_DAY:
                    raise RuntimeError(f"tripwire: price row {r['ticker']} {d} is in the holdout")
                self.raw[r["ticker"]][d] = Raw(
                    _dec(r["open"]),
                    _dec(r["high"]),
                    _dec(r["low"]),
                    Decimal(r["close"]),
                    _dec(r["volume"]),
                    _dec(r["turnover_try"]),
                    _dec(r["mcap_try"]),
                    _dec(r["free_float_mcap_try"]),
                )
        self.bench: Series = {}
        with (folder / "xu100.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                d = date.fromisoformat(r["d"])
                if d >= SEAL_DAY:
                    raise RuntimeError(f"tripwire: XU100 row {d} is in the holdout")
                self.bench[d] = Bar(float(r["open"]) if r["open"] else None, float(r["close"]))
        self.actions: dict[str, list[tuple[date, str, Decimal]]] = defaultdict(list)
        with (folder / "actions.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                ex = date.fromisoformat(r["ex_date"])
                if ex >= SEAL_DAY:
                    raise RuntimeError(f"tripwire: corporate action {r['ticker']} {ex} is in the holdout")
                self.actions[r["ticker"]].append((ex, r["kind"], Decimal(r["factor"])))
        links: dict[str, set[str]] = defaultdict(set)
        with (folder / "ticker_history.csv").open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                links[r["old_ticker"]].add(r["new_ticker"])
                links[r["new_ticker"]].add(r["old_ticker"])
        self.links = links
        self._series: dict[str, Series] = {}
        self._hlc: dict[str, dict[date, HLC]] = {}
        self._merged: dict[str, dict[date, Raw]] = {}
        self._dates: dict[str, list[date]] = {}

    @staticmethod
    def _notices(path: Path) -> list[Notice]:
        out: list[Notice] = []
        with path.open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                pub = _ts(r["published_at"])
                if pub >= SEAL:
                    raise RuntimeError(f"tripwire: notice {r['disclosure_index']} is in the holdout")
                out.append(
                    Notice(
                        idx=int(r["disclosure_index"]),
                        ticker=r["primary_ticker"],
                        cls=r["disclosure_class"],
                        subject=r["subject"],
                        reason=r["reason"],
                        is_noise=r["is_noise"] == "t",
                        route=r["subject_route"],
                        cls_type=r["cls_event_type"] or None,
                        published_at=pub,
                        available_at=_ts(r["available_at"]),
                        parsed_status=r["parsed_status"] or None,
                        direction=r["parsed_direction"] or None,
                        parsed=json.loads(r["parsed_json"]) if r["parsed_json"] else None,
                    )
                )
        out.sort(key=lambda n: (n.published_at, n.idx))
        return out

    def codes(self, t: str) -> list[str]:
        """core.ticker_codes: the rename chain, the requested code first."""
        seen, todo = {t}, [t]
        while todo:
            for nxt in self.links.get(todo.pop(), ()):
                if nxt not in seen:
                    seen.add(nxt)
                    todo.append(nxt)
        return [t, *sorted(seen - {t})]

    def factor(self, code: str, d: date) -> Decimal:
        """core.prices_daily_adj: product of the factors of the code's actions with ex_date > d."""
        out = Decimal(1)
        for ex, _kind, f in self.actions.get(code, ()):
            if ex > d:
                out *= f
        return out

    def merged(self, t: str) -> dict[date, Raw]:
        """DISTINCT ON (d) over the chain's codes, the requested code's row winning (adjusted to its own code)."""
        if t not in self._merged:
            rows: dict[date, Raw] = {}
            adj_rows: dict[date, tuple[Raw, Decimal]] = {}
            for code in reversed(self.codes(t)):
                for d, r in self.raw.get(code, {}).items():
                    rows[d] = r
                    adj_rows[d] = (r, self.factor(code, d))
            self._merged[t] = rows
            self._dates[t] = sorted(rows)
            self._series[t] = {
                d: Bar(None if r.open is None else float(r.open * f), float(r.close * f))
                for d, (r, f) in adj_rows.items()
            }
            self._hlc[t] = {
                d: HLC(
                    None if r.high is None else float(r.high * f),
                    None if r.low is None else float(r.low * f),
                    float(r.close * f),
                )
                for d, (r, f) in adj_rows.items()
            }
        return self._merged[t]

    def series(self, t: str) -> Series:
        self.merged(t)
        return self._series[t]

    def has_prices(self, t: str) -> bool:
        return bool(self.merged(t))

    def window(self, t: str, lo: date, hi: date) -> list[date]:
        """Dates with a row in [lo, hi)."""
        self.merged(t)
        ds = self._dates[t]
        return ds[bisect.bisect_left(ds, lo) : bisect.bisect_left(ds, hi)]

    def adv20(self, t: str, asof: date) -> Decimal | None:
        """kaptan.prices.reads.adv: mean TL turnover of the 20 sessions before `asof`, None below half coverage."""
        rows = self.merged(t)
        ds = self.window(t, add_sessions(asof, -20), asof)
        if len(ds) * 2 < 20:
            return None
        total = Decimal(0)
        for d in ds:
            r = rows[d]
            if r.turnover is not None:
                total += r.turnover
            elif r.volume is not None:
                total += r.close * r.volume
        return total / 20

    def median_turnover20(self, t: str, asof: date) -> Decimal | None:
        rows = self.merged(t)
        vals = [rows[d].turnover for d in self.window(t, add_sessions(asof, -20), asof) if rows[d].turnover is not None]
        return statistics.median(vals) if len(vals) * 2 >= 20 else None

    def last_row_before(self, t: str, d: date, max_age: int = 5) -> Raw | None:
        ds = self.window(t, add_sessions(d, -max_age), d)
        return self.merged(t)[ds[-1]] if ds else None

    def cost_bars(self, t: str, t0: date) -> list[HLC]:
        """holdout._bars over [t0 - 60, t0 - 1], the last atr_window + 1 of them (as `_outcome`)."""
        self.merged(t)
        hlc = self._hlc[t]
        ds = self.window(t, add_sessions(t0, -60), t0)
        return [hlc[d] for d in ds][-(DEFAULT_SIZING.atr_window + 1) :]

    def excluded(self, as_of: datetime) -> dict[str, set[date]]:
        """repo.excluded_days: E1-E4 event sessions of each company and ex-dates of bonus/rights issues/splits."""
        out: dict[str, set[date]] = defaultdict(set)
        for n in self.notices:
            if n.available_at < as_of and (n.route in E_CODES or n.cls_type in E_CODES):
                try:
                    out[n.ticker].add(event_session(n.published_at))
                except CalendarRangeError:
                    continue
        tickers = {n.ticker for n in self.notices}
        for t in tickers:
            for code in self.codes(t):
                for ex, kind, _f in self.actions.get(code, ()):
                    if kind in EXCLUDED_ACTION_KINDS:
                        out[t].add(ex)
        return out


# ── cross-sectional ranks (point in time: rows strictly before t0) ────────────────────────────────


class Ranks:
    def __init__(self, data: Data) -> None:
        self.data = data
        self._mcap: dict[date, list[float]] = {}
        self._adv: dict[date, list[float]] = {}

    def _all_mcaps(self, d: date) -> list[float]:
        if d not in self._mcap:
            self._mcap[d] = sorted(float(r[d].mcap) for r in self.data.raw.values() if d in r and r[d].mcap)
        return self._mcap[d]

    def _all_advs(self, t0: date) -> list[float]:
        if t0 not in self._adv:
            vals = [self.data.adv20(t, t0) for t in self.data.raw]
            self._adv[t0] = sorted(float(v) for v in vals if v is not None)
        return self._adv[t0]

    def mcap_pct(self, t: str, t0: date) -> float | None:
        d = prev_session(t0)
        row = self.data.merged(t).get(d)
        if row is None or not row.mcap:
            return None
        pool = self._all_mcaps(d)
        return bisect.bisect_left(pool, float(row.mcap)) / len(pool) if pool else None

    def adv_pct(self, t: str, t0: date) -> float | None:
        v = self.data.adv20(t, t0)
        if v is None:
            return None
        pool = self._all_advs(t0)
        return bisect.bisect_left(pool, float(v)) / len(pool) if pool else None

    def in_universe(self, t: str, t0: date) -> bool | None:
        """R03 proxy: U2 (median 20-session TL turnover >= 50 M) and U4 (free-float mcap >= 1.5 bn TL)."""
        med = self.data.median_turnover20(t, t0)
        row = self.data.last_row_before(t, t0)
        if med is None or row is None or row.ff_mcap is None:
            return None
        return med >= UNIV_ADV_MEDIAN_MIN and row.ff_mcap >= UNIV_FF_MCAP_MIN


# ── event definitions ─────────────────────────────────────────────────────────────────────────────


def base_ok(n: Notice) -> bool:
    return not n.is_noise and n.reason not in ("CORR", "CANC")


def is_type(n: Notice, code: str) -> bool:
    """kaptan.evidence.holdout.EVENT_ROW_SQL + the type match of EVENTS_SQL."""
    if not base_ok(n) or not (n.route == code or n.cls_type == code):
        return False
    if n.route == "E1" and n.parsed_status != "ok":
        return False
    return not (n.route == "E2" and n.direction != "buy")


def is_oda_generic(n: Notice) -> bool:
    return base_ok(n) and n.subject == ODA_GENERIC and n.cls == "ODA"


def is_program(n: Notice) -> bool:
    """A buyback notice without a transactions table: a programme or board decision, not an executed buy."""
    return base_ok(n) and n.subject == BUYBACK_SUBJECT and n.parsed_status != "ok"


def is_e2_sell(n: Notice) -> bool:
    return base_ok(n) and n.route == "E2" and n.cls == "ODA" and n.direction == "sell"


BASES: Final[dict[str, Callable[[Notice], bool]]] = {
    "E1": lambda n: is_type(n, "E1"),
    "E2": lambda n: is_type(n, "E2"),
    "E3": lambda n: is_type(n, "E3"),
    "E4": lambda n: is_type(n, "E4"),
    "ODA": is_oda_generic,
}


def _f(x: Any) -> float | None:
    try:
        return None if x in (None, "") else float(x)
    except (TypeError, ValueError):
        return None


def e1_intensity(n: Notice) -> float:
    """Sum of capital_ratio_pct of the table's transactions dated within 10 calendar days up to publication."""
    pub = n.published_at.astimezone(IST).date()
    total = 0.0
    for tr in (n.parsed or {}).get("transactions") or []:
        try:
            d = date.fromisoformat(str(tr.get("date")))
        except ValueError:
            continue
        if pub - timedelta(days=10) <= d <= pub:
            total += _f(tr.get("capital_ratio_pct")) or 0.0
    return total


def e2_delta_pct(n: Notice) -> float | None:
    rows = (n.parsed or {}).get("rows") or []
    deltas = [(_f(r.get("end_capital_pct")), _f(r.get("start_capital_pct"))) for r in rows]
    vals = [e - s for e, s in deltas if e is not None and s is not None]
    return sum(vals) if vals else None


def e2_holder_pct(n: Notice) -> float | None:
    vals = [_f(r.get("end_capital_pct")) for r in (n.parsed or {}).get("rows") or []]
    vals = [v for v in vals if v is not None]
    return max(vals) if vals else None


def pub_slot(n: Notice) -> str:
    local = n.published_at.astimezone(IST)
    if not is_trading_day(local.date()) or local.time() > LATE_CUTOFF:
        return "after"
    return "pre" if local.time() < EARLY_CUTOFF else "in"


@dataclass(frozen=True, slots=True)
class Ctx:
    """What a definition may look at: the data, ranks, discovery-only thresholds and per-ticker history."""

    data: Data
    ranks: Ranks
    thresholds: Mapping[str, float]
    history: Mapping[str, Mapping[str, list[tuple[datetime, date]]]]  # kind → ticker → [(available_at, session)]


def prior_count(ctx: Ctx, kind: str, n: Notice, sessions: int, exclude_self: bool = True) -> int:
    """Events of `kind` of the same ticker known before n's publication, event session within `sessions`."""
    s = event_session(n.published_at)
    lo = add_sessions(s, -sessions)
    return sum(
        1
        for avail, sess in ctx.history.get(kind, {}).get(n.ticker, ())
        if avail < n.published_at and lo <= sess <= s and not (exclude_self and avail == n.available_at and sess == s)
    )


def build_history(notices: Iterable[Notice]) -> dict[str, dict[str, list[tuple[datetime, date]]]]:
    kinds: dict[str, Callable[[Notice], bool]] = {
        **BASES,
        "PROG": is_program,
        "NEWS": lambda n: base_ok(n) and n.cls == "ODA",
    }
    out: dict[str, dict[str, list[tuple[datetime, date]]]] = {k: defaultdict(list) for k in kinds}
    for n in notices:
        for k, pred in kinds.items():
            if pred(n):
                try:
                    out[k][n.ticker].append((n.available_at, event_session(n.published_at)))
                except CalendarRangeError:
                    continue
    return out


@dataclass(frozen=True, slots=True)
class Variant:
    vid: str
    family: str
    label: str
    horizon: int
    select: Callable[[Notice, Ctx], bool] = field(repr=False)
    shift_after_t0: bool = False  # reaction family: enter at the open after the reaction session t0
    reaction: str | None = None  # "up" / "down"


def _t0(n: Notice) -> date:
    return entry_session(n.published_at)


def registry(subjects: Sequence[str]) -> list[Variant]:
    """Every variant tried. The order and the ids are the pre-registered family; nothing is added after a result."""
    vs: list[Variant] = []
    # S: every KAP subject with >= SUBJECT_MIN_NOTICES discovery notices of a priced ticker, plus the circuit breaker
    for i, subj in enumerate(subjects, 1):
        for h in (1, 5, 20):
            if subj == CIRCUIT_BREAKER:
                sel = lambda n, c, s=subj: n.subject == s and n.reason not in ("CORR", "CANC")  # noqa: E731
            else:
                sel = lambda n, c, s=subj: base_ok(n) and n.subject == s  # noqa: E731
            vs.append(Variant(f"S{i:02d}-H{h}", "S konu", subj, h, sel))
    # T: the holdout's own E1-E4 definitions at every horizon
    for code in E_CODES:
        for h in (1, 5, 20):
            vs.append(
                Variant(f"T-{code}-H{h}", "T tip", f"{code} (holdout tanımı)", h, lambda n, c, k=code: is_type(n, k))
            )
    # R: first-session reaction (raw close-to-close of t0 incl. the gap), entry at the next open
    for base in (*BASES, "ALL"):
        pred = BASES.get(base, base_ok)
        for move in ("up", "down"):
            for h in (5, 20):
                vs.append(
                    Variant(
                        f"R-{base}-{move}-H{h}",
                        "R tepki",
                        f"{base}, t0 getirisi {'≥ +5' if move == 'up' else '≤ −5'} %, giriş t0+1 açılış",
                        h,
                        lambda n, c, p=pred: p(n),
                        shift_after_t0=True,
                        reaction=move,
                    )
                )
    # Z: size / liquidity buckets at the base's primary horizon (ranks among all priced stocks before t0)
    buckets: dict[str, Callable[[Notice, Ctx], bool]] = {
        "mcap-alt3": lambda n, c: (p := c.ranks.mcap_pct(n.ticker, _t0(n))) is not None and p < 1 / 3,
        "mcap-ust3": lambda n, c: (p := c.ranks.mcap_pct(n.ticker, _t0(n))) is not None and p >= 2 / 3,
        "adv-alt3": lambda n, c: (p := c.ranks.adv_pct(n.ticker, _t0(n))) is not None and p < 1 / 3,
        "adv-ust3": lambda n, c: (p := c.ranks.adv_pct(n.ticker, _t0(n))) is not None and p >= 2 / 3,
        "evren-ici": lambda n, c: c.ranks.in_universe(n.ticker, _t0(n)) is True,
        "evren-disi": lambda n, c: c.ranks.in_universe(n.ticker, _t0(n)) is False,
    }
    for base, pred in BASES.items():
        for bname, bsel in buckets.items():
            vs.append(
                Variant(
                    f"Z-{base}-{bname}",
                    "Z boyut/likidite",
                    f"{base}, {bname}",
                    PRIMARY_H[base],
                    lambda n, c, p=pred, b=bsel: p(n) and b(n, c),
                )
            )
    # C: combinations, repeats, initiations, clustering
    combos: dict[str, tuple[str, Callable[[Notice, Ctx], bool]]] = {
        "C01": (
            "E2 alış, son 20 seansta E1 var",
            lambda n, c: is_type(n, "E2") and prior_count(c, "E1", n, LOOKBACK_COMBO) > 0,
        ),
        "C02": (
            "E1, son 20 seansta E2 alış var",
            lambda n, c: is_type(n, "E1") and prior_count(c, "E2", n, LOOKBACK_COMBO) > 0,
        ),
        "C03": (
            "E2 alış, son 20 seansta başka E2 alış var",
            lambda n, c: is_type(n, "E2") and prior_count(c, "E2", n, LOOKBACK_COMBO) > 0,
        ),
        "C04": (
            "E1, son 20 seansta ≥ 2 E1 (süren geri alım)",
            lambda n, c: is_type(n, "E1") and prior_count(c, "E1", n, LOOKBACK_COMBO) >= 2,
        ),
        "C05": (
            "E1, son 120 seansta E1 yok (geri alıma başlama)",
            lambda n, c: is_type(n, "E1") and prior_count(c, "E1", n, LOOKBACK_FIRST) == 0,
        ),
        "C06": (
            "E2 alış, son 120 seansta E2 alış yok",
            lambda n, c: is_type(n, "E2") and prior_count(c, "E2", n, LOOKBACK_FIRST) == 0,
        ),
        "C07": (
            "E4, son 20 seansta E1 var",
            lambda n, c: is_type(n, "E4") and prior_count(c, "E1", n, LOOKBACK_COMBO) > 0,
        ),
        "C08": (
            "geri alım programı/kararı (tablo yok), son 120 seansta yok",
            lambda n, c: is_program(n) and prior_count(c, "PROG", n, LOOKBACK_FIRST) == 0,
        ),
        "C09": (
            "genel ÖDA, son 5 seansta ≥ 3 başka ÖDA (haber kümesi)",
            lambda n, c: is_oda_generic(n) and prior_count(c, "NEWS", n, 5) >= 3,
        ),
        "C10": (
            "E3, son 20 seansta başka E3 var",
            lambda n, c: is_type(n, "E3") and prior_count(c, "E3", n, LOOKBACK_COMBO) > 0,
        ),
        "C11": ("E2 net satış (ÖDA, tablo okunur)", lambda n, c: is_e2_sell(n)),
        "C12": (
            "E1 (120 seansta ilk), son 60 seansta program kararı var",
            lambda n, c: (
                is_type(n, "E1") and prior_count(c, "E1", n, LOOKBACK_FIRST) == 0 and prior_count(c, "PROG", n, 60) > 0
            ),
        ),
    }
    for cid, (label, sel) in combos.items():
        for h in (5, 20):
            vs.append(Variant(f"{cid}-H{h}", "C kombinasyon", label, h, sel))
    # P: publication time
    for base, pred in BASES.items():
        for slot, name in (
            ("pre", "09:40 öncesi"),
            ("in", "seans içi 09:40–18:10"),
            ("after", "18:10 sonrası / tatil"),
        ):
            for h in (1, 5):
                vs.append(
                    Variant(
                        f"P-{base}-{slot}-H{h}",
                        "P yayın saati",
                        f"{base}, {name}",
                        h,
                        lambda n, c, p=pred, s=slot: p(n) and pub_slot(n) == s,
                    )
                )
    # X: cheap text features from the deterministic table reader (thresholds = discovery medians, no returns)
    xs: dict[str, tuple[str, Callable[[Notice, Ctx], bool]]] = {
        "X1": (
            "E1, 10 günlük geri alım/sermaye ≥ keşif medyanı",
            lambda n, c: is_type(n, "E1") and e1_intensity(n) >= c.thresholds["e1_intensity"],
        ),
        "X2": (
            "E1, 10 günlük geri alım/sermaye < keşif medyanı",
            lambda n, c: is_type(n, "E1") and e1_intensity(n) < c.thresholds["e1_intensity"],
        ),
        "X3": (
            "E2 alış, sermaye payı artışı ≥ keşif medyanı",
            lambda n, c: is_type(n, "E2") and (v := e2_delta_pct(n)) is not None and v >= c.thresholds["e2_delta"],
        ),
        "X4": (
            "E2 alış, sermaye payı artışı < keşif medyanı",
            lambda n, c: is_type(n, "E2") and (v := e2_delta_pct(n)) is not None and v < c.thresholds["e2_delta"],
        ),
        "X5": (
            "E2 alış, alıcının payı ≥ %10 (büyük ortak)",
            lambda n, c: is_type(n, "E2") and (v := e2_holder_pct(n)) is not None and v >= HOLDER_PCT,
        ),
        "X6": (
            "E2 alış, alıcının payı < %10",
            lambda n, c: is_type(n, "E2") and (v := e2_holder_pct(n)) is not None and v < HOLDER_PCT,
        ),
    }
    for xid, (label, sel) in xs.items():
        for h in (5, 20):
            vs.append(Variant(f"{xid}-H{h}", "X metin özelliği", label, h, sel))
    return vs


def eligible_subjects(data: Data) -> list[str]:
    lo, hi = PERIODS["disc"]
    counts: dict[str, int] = defaultdict(int)
    for n in data.notices:
        in_period = lo <= n.published_at < hi and data.has_prices(n.ticker)
        if in_period and (base_ok(n) or n.subject == CIRCUIT_BREAKER):
            counts[n.subject] += 1
    return sorted(s for s, c in counts.items() if c >= SUBJECT_MIN_NOTICES)


def discovery_thresholds(data: Data) -> dict[str, float]:
    lo, hi = PERIODS["disc"]
    disc = [n for n in data.notices if lo <= n.published_at < hi]
    e1 = [e1_intensity(n) for n in disc if is_type(n, "E1")]
    e2 = [v for n in disc if is_type(n, "E2") and (v := e2_delta_pct(n)) is not None]
    return {"e1_intensity": statistics.median(e1), "e2_delta": statistics.median(e2)}


# ── measurement (the holdout's code) ──────────────────────────────────────────────────────────────


def to_event(n: Notice, shift_t0: date | None) -> PastEvent:
    pub, avail = n.published_at, n.available_at
    if shift_t0 is not None:  # the reaction is known at t0's close: enter at the next open
        pub = datetime.combine(shift_t0, time(18, 30), tzinfo=IST)
        avail = max(avail, pub)
    return PastEvent(f"evt:kap:{n.idx}", n.ticker, "", n.subject, pub, avail)


def reaction_ok(data: Data, n: Notice, move: str) -> date | None:
    """t0 when its raw-adjusted close-to-close return passes the move, else None."""
    try:
        t0 = _t0(n)
        prev = prev_session(t0)
    except CalendarRangeError:
        return None
    s = data.series(n.ticker)
    if t0 not in s or prev not in s or s[prev].close <= 0:
        return None
    r = s[t0].close / s[prev].close - 1
    return t0 if (r >= REACTION_MOVE if move == "up" else r <= -REACTION_MOVE) else None


def measure(
    data: Data, events: list[PastEvent], horizon: int, as_of: datetime, excluded: Mapping[str, set[date]]
) -> dict[str, Any]:
    tickers = {e.ticker for e in events}
    series = {t: data.series(t) for t in tickers if data.has_prices(t)}
    result = study(events, series, data.bench, as_of, [horizon], excluded, car_model=CAR_MODEL)
    outcomes: list[Outcome] = []
    residuals: list[dict[date, float]] = []
    floor = float(DEFAULT_SIZING.floor_round_trip)
    for r in result.results:
        if r.t0 >= SEAL_DAY or add_sessions(r.t0, horizon - 1) >= SEAL_DAY:
            raise RuntimeError(f"tripwire: window of {r.event.ref_id} reaches the holdout")
        stock = series[r.event.ticker]
        resid = residual_series(stock, data.bench, estimation_days(event_session(r.event.published_at)), r.model)
        sigma = statistics.stdev(resid.values()) if len(resid) > 1 else None
        bars = data.cost_bars(r.event.ticker, r.t0)
        adv = data.adv20(r.event.ticker, r.t0)
        base, sens = event_cost(bars, adv, BASE), event_cost(bars, adv, SENSITIVITY)
        bar = stock.get(r.t0)
        outcomes.append(
            Outcome(
                car=r.cars[horizon],
                sigma=sigma,
                cost_base=floor if base is None else base,
                cost_sensitivity=floor if sens is None else sens,
                open_known=bar is not None and bar.open is not None,
                costs_known=base is not None,
            )
        )
        residuals.append(resid)
    corr = mean_pairwise_corr(residuals)
    rep = type_report(outcomes, horizon, corr)
    gross = scenario([replace(o, cost_base=0.0) for o in outcomes], "cost_base", horizon, corr)
    years = defaultdict(int)
    for r in result.results:
        years[r.t0.year] += 1
    return {
        "n": rep["n"],
        "n_raw": result.n_raw,
        "dropped": result.dropped,
        "base": rep["base"],
        "sensitivity": rep["sensitivity"],
        "gross": gross,
        "costs_floor_only": rep["costs_floor_only"],
        "tickers": len({r.event.ticker for r in result.results}),
        "years": dict(years),
    }


# ── the run ───────────────────────────────────────────────────────────────────────────────────────

_STATE: dict[str, Any] = {}


def _init(folder: str) -> None:
    data = Data(Path(folder))
    subjects = eligible_subjects(data)
    ctx = Ctx(data, Ranks(data), discovery_thresholds(data), build_history(data.notices))
    _STATE.update(
        data=data,
        ctx=ctx,
        variants={v.vid: v for v in registry(subjects)},
        excluded={k: data.excluded(PERIODS[k][1]) for k in PERIODS},
    )


def _events_for(v: Variant, period: str) -> list[PastEvent]:
    data: Data = _STATE["data"]
    ctx: Ctx = _STATE["ctx"]
    lo, hi = PERIODS[period]
    out: list[PastEvent] = []
    for n in data.notices:
        if not (lo <= n.published_at < hi) or not data.has_prices(n.ticker):
            continue
        try:
            if not v.select(n, ctx):
                continue
            shift = reaction_ok(data, n, v.reaction) if v.shift_after_t0 and v.reaction else None
        except CalendarRangeError:
            continue
        if v.shift_after_t0 and shift is None:
            continue
        out.append(to_event(n, shift))
    return out


def _run_one(vid: str) -> dict[str, Any]:
    v: Variant = _STATE["variants"][vid]
    out: dict[str, Any] = {"vid": vid, "family": v.family, "label": v.label, "horizon": v.horizon}
    for period in PERIODS:
        events = _events_for(v, period)
        as_of = PERIODS[period][1]
        out[period] = measure(_STATE["data"], events, v.horizon, as_of, _STATE["excluded"][period])
    return out


def judge(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    def p_of(t: float | None) -> float:
        return 1.0 if t is None else two_sided_p(t)

    p_long = [p_of(r["disc"]["base"]["t_bmp_kp"]) for r in rows]
    p_gross = [p_of(r["disc"]["gross"]["t_bmp_kp"]) for r in rows]
    q_long, h_long = benjamini_hochberg(p_long), holm(p_long)
    q_gross, h_gross = benjamini_hochberg(p_gross), holm(p_gross)
    out = []
    for r, ql, hl, qg, hg in zip(rows, q_long, h_long, q_gross, h_gross, strict=True):
        d, c = r["disc"], r["conf"]
        db, cb, dg, cg = d["base"], c["base"], d["gross"], c["gross"]
        long_disc = (
            d["n"] >= N_MIN_DISC
            and (db["mean_car_net"] or 0) > 0
            and (db["t_bmp_kp"] or 0) >= T_MIN
            and (d["sensitivity"]["mean_car_net"] or 0) > 0
            and ql <= Q_MAX
        )
        long_conf = c["n"] >= N_MIN_CONF and (cb["mean_car_net"] or 0) > 0 and (cb["t_bmp_kp"] or 0) >= T_MIN
        avoid_disc = (
            d["n"] >= N_MIN_DISC and (dg["mean_car"] or 0) < 0 and (dg["t_bmp_kp"] or 0) <= -T_MIN and qg <= Q_MAX
        )
        avoid_conf = c["n"] >= N_MIN_CONF and (cg["mean_car"] or 0) < 0 and (cg["t_bmp_kp"] or 0) <= -T_MIN
        out.append(
            {
                **r,
                "q_long": ql,
                "holm_long": hl,
                "q_gross": qg,
                "holm_gross": hg,
                "long_disc": long_disc,
                "long_survivor": long_disc and long_conf,
                "avoid_disc": avoid_disc,
                "avoid_survivor": avoid_disc and avoid_conf,
            }
        )
    return out


def run(folder: Path, out: Path, workers: int) -> None:
    out.mkdir(parents=True, exist_ok=True)
    _init(str(folder))
    vids = list(_STATE["variants"])
    started = _time.time()
    if workers > 1:
        with ProcessPoolExecutor(workers, initializer=_init, initargs=(str(folder),)) as pool:
            rows = list(pool.map(_run_one, vids, chunksize=1))
    else:
        rows = [_run_one(v) for v in vids]
    judged = judge(rows)
    meta = {
        "variants": len(vids),
        "seconds": round(_time.time() - started),
        "thresholds": _STATE["ctx"].thresholds,
        "script_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "latest_notice": max(n.published_at for n in _STATE["data"].notices).isoformat(),
        "latest_price": max(max(r) for r in _STATE["data"].raw.values() if r).isoformat(),
        "latest_bench": max(_STATE["data"].bench).isoformat(),
    }
    (out / "results.json").write_text(
        json.dumps({"meta": meta, "rows": judged}, ensure_ascii=False, indent=1, default=str), encoding="utf-8"
    )
    print(json.dumps(meta, ensure_ascii=False))
    print("long survivors:", [r["vid"] for r in judged if r["long_survivor"]])
    print("long discovery passes:", [r["vid"] for r in judged if r["long_disc"]])
    print("avoid survivors:", [r["vid"] for r in judged if r["avoid_survivor"]])


def list_variants(folder: Path) -> None:
    data = Data(folder)
    subjects = eligible_subjects(data)
    vs = registry(subjects)
    fams: dict[str, int] = defaultdict(int)
    for v in vs:
        fams[v.family] += 1
        print(f"{v.vid}\t{v.horizon}\t{v.label}")
    print(
        json.dumps({"total": len(vs), "families": fams, "thresholds": discovery_thresholds(data)}, ensure_ascii=False)
    )


def export(out: Path) -> None:
    """Read-only \\copy of the pre-2025 rows from the live database (no write, no holdout row)."""
    out.mkdir(parents=True, exist_ok=True)
    for name, sql in EXPORTS.items():
        cmd = [
            "docker",
            "exec",
            "kaptan-stack-postgres-1",
            "psql",
            "-U",
            "kaptan_owner",
            "-d",
            "kaptan",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            f"\\copy ({sql}) to stdout with csv header",
        ]
        with (out / name).open("wb") as f:
            subprocess.run(cmd, stdout=f, check=True)


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("export")
    e.add_argument("--out", type=Path, required=True)
    ls = sub.add_parser("list")
    ls.add_argument("--data", type=Path, required=True)
    r = sub.add_parser("run")
    r.add_argument("--data", type=Path, required=True)
    r.add_argument("--out", type=Path, required=True)
    r.add_argument("--workers", type=int, default=1)
    a = p.parse_args(argv)
    if a.cmd == "export":
        export(a.out)
    elif a.cmd == "list":
        list_variants(a.data)
    else:
        run(a.data, a.out, a.workers)
    return 0


if __name__ == "__main__":
    sys.exit(main())
