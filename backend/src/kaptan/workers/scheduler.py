"""worker-scheduler (04 §scheduler, M3 B1): the market day's jobs on one Europe/Istanbul clock.

    uv run python -m kaptan.workers.scheduler                         # the loop (leader lock, heartbeat)
    uv run python -m kaptan.workers.scheduler list                    # the table below
    uv run python -m kaptan.workers.scheduler run eod_prices --day 2026-10-20

A small hand-written table (no cron library). Every TICK_S the loop asks, per job, "is a slot due and not
done yet?":
- a daily job's slot is its Istanbul day; it is due from its time on, on the days it runs (BIST trading
  days for market jobs, `prices/calendar.py`) and, for a chained job, once its predecessor finished that
  day. A finished `ops.job_runs` row for (job, slot) means done, so a restart later the same day catches a
  missed run up once (trigger `catchup`) and never runs it twice; a missed day is not replayed.
- an interval job's slot is the current Istanbul minute rounded down to its period (in-session jobs only
  between the open and the session close).
Each run gets its own pooled connection, a timeout and its own row (summary JSON, error class only); one
failing or hanging job never stops the others. A failed slot is not retried by the loop: run it by hand.

SSE: exits publish `approval.requested` per new exit card plus
`counters`; a regime change publishes `regime`.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import logging
import sys
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import asdict, dataclass, field, is_dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Final, Literal

import redis.asyncio as aioredis
from psycopg.types.json import Jsonb

from kaptan.alerts import run_alert_watch
from kaptan.api.loop import run
from kaptan.db import create_pool
from kaptan.ops.runtime import run_worker_process
from kaptan.prices.calendar import (
    IST,
    SESSION_OPEN,
    CalendarRangeError,
    is_trading_day,
    istanbul_date,
    session_close,
)
from kaptan.prices.eod import CORE_TICKERS_SQL
from kaptan.settings import ConfigError, Settings, cloud_watcher_on, get_settings
from kaptan.telegram.runner import run_telegram

log = logging.getLogger("kaptan.workers.scheduler")

TICK_S: Final = 20.0
DEFAULT_TIMEOUT_S: Final = 15 * 60.0
XU100: Final = "XU100"
Days = Literal["daily", "trading", "weekdays", "monday", "friday", "tue_sat"]
Trigger = Literal["schedule", "catchup", "manual"]


@dataclass(frozen=True, slots=True)
class Ctx:
    """What a job may use: settings, the pool, Redis (SSE) and the HTTP client factory."""

    settings: Settings
    pool: Any
    redis: Any
    http: Callable[[], Any]


JobFn = Callable[[Any, Ctx, date, datetime], Awaitable[Any]]


@dataclass(frozen=True, slots=True)
class Job:
    name: str
    fn: JobFn
    at: time | None = None  # daily jobs
    every_min: int | None = None  # interval jobs
    days: Days = "trading"
    in_session: bool = False
    after: str | None = None  # a daily job that waits for this one to finish the same day
    timeout_s: float = DEFAULT_TIMEOUT_S
    #: The job manages its own transaction (commits before publishing): the runner does not commit.
    own_tx: bool = False


# ── job bodies ────────────────────────────────────────────────────────────────


async def _polite(ctx: Ctx, body: Callable[[Any], Awaitable[Any]]) -> Any:
    from kaptan.prices.http import PoliteClient

    async with ctx.http() as http:
        return await body(PoliteClient(http, min_interval_s=ctx.settings.prices_min_interval_s))


async def _tickers(conn: Any, sql: str, params: Any = ()) -> list[str]:
    async with conn.cursor() as cur:
        await cur.execute(sql, params)
        return [str(r["ticker"]) for r in await cur.fetchall()]


HELD_SQL: Final = """
SELECT ticker FROM trading.positions WHERE qty > 0
UNION SELECT ticker FROM trading.orders WHERE status IN ('pending_open', 'accepted')
ORDER BY ticker
"""
#: The person's watchlist is always priced: a watched stock outside the universe is analysed, so its price and
#: turnover (ADV) must be there for the risk gate to size it.
WATCHED_SQL: Final = "SELECT ticker FROM core.watchlist ORDER BY ord"
#: A card waiting for the person's decision: approving it re-checks R09 against the latest price, so the price of
#: a share that is neither held nor watched must stay fresh for as long as the card can be approved.
AWAITING_SQL: Final = """
SELECT DISTINCT card->>'ticker' AS ticker FROM trading.approvals
 WHERE status IN ('pending', 'claimed') AND card->>'ticker' IS NOT NULL ORDER BY 1
"""
#: The book's evening tickers (kaptan.prices.eod; kept here for the readers that import it).
EOD_TICKERS_SQL: Final = CORE_TICKERS_SQL


async def job_issuer_profiles(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.reference.profiles import run_issuer_profiles

    return await _polite(ctx, lambda c: run_issuer_profiles(conn, now, client=c))


async def job_market_changes(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.reference.profiles import sync_market_changes

    return await sync_market_changes(conn, now)


async def job_universe(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.reference.universe import run_universe

    return await run_universe(conn, day, now=now)


async def job_tedbir(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.reference.tedbir import run_tedbir_sync, spk_bulletin_source

    return await run_tedbir_sync(conn, now, bulletin=spk_bulletin_source(ctx.settings, clock=lambda: now))


async def job_morning_brief(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.brief.store import run_morning_brief

    return await run_morning_brief(conn, day, now, live_marks=ctx.settings.prices_live, redis=ctx.redis)


async def job_signal_lines(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """One cheap model call for each thin, important disclosure of a held or watched stock (kaptan.signal.llm).
    Nothing waits for it: the rule-made line is already shown. No model key or no quota: nothing happens."""
    from kaptan.llm.factory import build_live_provider
    from kaptan.llm.usage import sync_usage
    from kaptan.settings import has_llm_provider
    from kaptan.signal.llm import enrich_recent

    if not has_llm_provider(ctx.settings):
        return {"lines": 0, "skipped": "no model configured"}
    async with ctx.http() as http:
        provider = build_live_provider(ctx.settings, redis=ctx.redis, http=http)
        stored = await enrich_recent(conn, provider, now)
        await conn.commit()
        await sync_usage(conn, provider)
    return {"lines": stored}


async def job_quotes(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.alerts.price import open_tickers
    from kaptan.prices.intraday import refresh_quotes

    # the held shares, the watched ones, the ones with a card waiting for a decision and the ones with a waiting
    # price alert (Ayarlar · Fiyat uyarıları)
    listed = [await _tickers(conn, sql) for sql in (HELD_SQL, WATCHED_SQL, AWAITING_SQL)]
    tickers = sorted({t for group in listed for t in group} | set(await open_tickers(conn)))
    if not tickers:
        return {"tickers": 0}
    return await _polite(ctx, lambda c: refresh_quotes(conn, tickers, now, client=c))


async def job_price_alerts(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Fire the price alerts whose price was reached (after the quotes of the same slot)."""
    from kaptan.alerts.config import alert_config
    from kaptan.alerts.price import check_alerts

    fired = await check_alerts(conn, now, redis=ctx.redis, pool=ctx.pool, cfg=alert_config(ctx.settings))
    return {"fired": fired}


async def job_weekly_summary(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Friday evening: the phone gets one generic sentence; the page is in the app (/hafta)."""
    from dataclasses import replace

    from kaptan.alerts.announce import announce
    from kaptan.alerts.config import alert_config
    from kaptan.settings import cloud_watcher_on

    cfg = alert_config(ctx.settings)
    if cloud_watcher_on(ctx.settings):  # the Worker's weekend summary replaces the generic Telegram sentence
        cfg = replace(cfg, telegram=None)
    outcome = await announce(ctx.pool, ctx.redis, cfg, "weekly", now=now)
    return {"outcome": outcome}


async def job_cloud_sync(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Every 10 minutes (and at start): tell the Cloudflare Worker the held and watched tickers, then apply what
    the person pressed on the phone while this computer was off. Off unless CLOUD_WATCHER_URL and CLOUD_SYNC_SECRET
    are both set."""
    from kaptan.cloud.actions import pull_actions
    from kaptan.cloud.sync import sync_once
    from kaptan.settings import cloud_watcher_on

    if not cloud_watcher_on(ctx.settings):
        return {"skipped": "cloud watcher not configured"}
    await conn.rollback()  # no transaction stays open across a request
    synced = await sync_once(ctx.settings, ctx.pool, ctx.redis, now)
    pulled = await pull_actions(ctx.settings, ctx.pool, now) if synced["ok"] else {"applied": 0, "left": 0}
    return {"synced": synced["ok"], **pulled}


async def _telegram_parts(conn: Any, ctx: Ctx) -> tuple[Any, dict[str, Any], frozenset[str]] | None:
    from kaptan.alerts.announce import read_prefs
    from kaptan.telegram import store as tg_store
    from kaptan.telegram.runner import make_api

    api = await make_api(ctx.settings, ctx.pool)
    state = await tg_store.get_state(conn)
    if api is None or state.get("chat_id") is None:
        return None
    return api, state, frozenset((await read_prefs(ctx.pool))["muted"])


async def job_telegram_morning(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """08:45 on trading days: the one morning message to Telegram (nothing when no phone is paired)."""
    if cloud_watcher_on(ctx.settings):
        return {"sent": False, "reason": "the cloud watcher sends it"}
    from kaptan.alerts.announce import take_carried
    from kaptan.telegram.morning import send_morning

    parts = await _telegram_parts(conn, ctx)
    if parts is None:
        return {"sent": False, "reason": "not paired"}
    api, state, muted = parts
    return {"sent": await send_morning(conn, api, state, muted, now, carried_notes=await take_carried(ctx.redis))}


async def job_telegram_weekend(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """18:30 on the last trading day before a closed day: a short summary instead of silence over the weekend, with
    this week's learning line (kaptan.learn). With the cloud watcher on the Worker sends the summary and this PC sends
    only the learning line (it needs the PC, like a suggestion; single-sender rule, kaptan.telegram.runner)."""
    from kaptan.learn.weekly import mark_told, telegram_line
    from kaptan.telegram.morning import send_learning, send_weekend

    learned = await telegram_line(conn, now)
    line = None if learned is None else learned[1]
    cloud = cloud_watcher_on(ctx.settings)
    if cloud and line is None:
        return {"sent": False, "reason": "the cloud watcher sends it"}
    parts = await _telegram_parts(conn, ctx)
    if parts is None:
        return {"sent": False, "reason": "not paired"}
    api, state, muted = parts
    if cloud and line is not None:
        sent = await send_learning(conn, api, state, line, now)
    else:
        sent = await send_weekend(conn, api, state, muted, now, line)
    if sent and learned is not None:
        await mark_told(conn, learned[0], now)
        await conn.commit()
    return {"sent": sent, "learning": sent and line is not None}


async def job_fx_rates(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """`fx_rates` (17:00): today's TCMB bulletin into core.fx_rates (USD/TRY strip, Param's dollar comparison).
    TCMB publishes it by 16:30; a missing or broken bulletin is reported, the next day's run catches up the day
    through the archive only when someone runs `fx_backfill`."""
    from kaptan.market.fx import FxSourceError, fetch_today
    from kaptan.market.fx_store import upsert_rates

    async with ctx.http() as http:
        try:
            rates = await fetch_today(http)
        except FxSourceError as exc:
            return {"rates": 0, "error": str(exc)[:200]}
    return {"rates": await upsert_rates(conn, rates)}


async def job_eod_prices(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """`eod_prices` (18:30): raw + adjusted bars and corporate actions (prices.ingest) of the book's tickers
    (eligible universe, watchlist, held/pending, XU100) over the refill window (prices.eod)."""
    from kaptan.prices.eod import core_tickers, fetch_many
    from kaptan.prices.ingest import ALL_SOURCES

    tickers = await core_tickers(conn, day)
    await conn.commit()
    return await _polite(ctx, lambda c: fetch_many(conn, c, tickers, day, now, ALL_SOURCES))


async def job_market_prices(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """`market_prices` (after eod_prices): every other listed share from İş Yatırım (prices.eod), so an E1/E2
    of any stock has its price and turnover, and the universe keeps seeing the whole market."""
    from kaptan.prices.eod import MARKET_SOURCES, fetch_many, market_tickers

    tickers = await market_tickers(conn, day)
    await conn.commit()
    return await _polite(ctx, lambda c: fetch_many(conn, c, tickers, day, now, MARKET_SOURCES))


async def job_exits(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """X1–X6 after the close; new exit cards go out as SSE `approval.requested` + `counters` after commit."""
    from kaptan.disclosures.counters import day_counters
    from kaptan.events.publish import publish
    from kaptan.portfolio.exits import run_exits

    report = await run_exits(conn, day, now=now)
    await conn.commit()
    for card in report.cards:
        await publish(ctx.redis, "desk", "approval.requested", card)
    if report.cards:
        await publish(ctx.redis, "feed", "counters", await day_counters(conn, now))
        await conn.rollback()
    return {"cards": len(report.cards), "stops_moved": report.stops_moved, "skipped": len(report.skipped)}


async def job_pnl_eod(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.risk.pnl_eod import run_pnl_eod

    return {"rows": len(await run_pnl_eod(conn, day))}


async def job_regime(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """06 §9 after the EOD prices; a change goes out as SSE desk `regime` (the new RiskStatus) after commit."""
    from kaptan.events.publish import publish
    from kaptan.risk.regime import run_regime
    from kaptan.risk.status import risk_status

    result = await run_regime(conn, day)
    if result is None:
        return None  # not a session or no XU100 close: nothing written
    await conn.commit()
    if result.changed:
        status = await risk_status(conn, now)
        await conn.rollback()
        await publish(ctx.redis, "desk", "regime", status)
    return result


async def job_intraday_archive(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.prices.intraday import run_intraday_archive

    return await _polite(ctx, lambda c: run_intraday_archive(conn, day, client=c, now=now))


async def job_event_returns(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.reference.event_returns import run_event_returns

    return await run_event_returns(conn, day, now=now)


async def job_learn_nightly(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """After `event_returns`: the decisions whose window closed get their real return; calibration is refit."""
    from kaptan.learn.calibration import mature

    return await mature(conn, now)


async def job_learn_weekly(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Friday after the close: the "Ne öğrendim" pass (one step per rule at most, every guard, the switch)."""
    from kaptan.learn.weekly import run_pass

    doc = await run_pass(conn, now, mode="apply")
    return {"applied": doc["applied"], "rejected": len(doc["rejected"]), "pool": doc["pool_n"]}


async def job_shadow_returns(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.portfolio.shadow import run_shadow_returns

    return await run_shadow_returns(conn, day, now=now)


async def job_fundamentals(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.fundamentals.store import run_fundamentals

    return await _polite(ctx, lambda c: run_fundamentals(conn, now, client=c))


async def job_opinions_bist(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Kurumlar ne diyor? (BIST, after the close): İş Yatırım's list, hedeffiyat.com.tr, Yahoo consensus."""
    from kaptan.opinions.runner import refresh

    return await refresh(conn, live=ctx.settings.prices_live, now=now, markets=("bist",))


async def job_opinions_us(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    """Kurumlar ne diyor? (US, after the New York close): Yahoo consensus and upgrade/downgrade history."""
    from kaptan.opinions.runner import refresh

    return await refresh(conn, live=ctx.settings.prices_live, now=now, markets=("abd",))


async def job_dq(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.dq.run import run_dq

    results = await run_dq(conn, day, now=now)
    return {"checks": len(results), "failed": [r.code for r in results if not r.passed]}


async def job_audit_anchor(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.audit.anchor import anchor_chain

    path = Path(ctx.settings.audit_anchor_file) if ctx.settings.audit_anchor_file else None
    return await anchor_chain(conn, now, write=True, anchor_file=path, redis=ctx.redis)


async def job_retention(conn: Any, ctx: Ctx, day: date, now: datetime) -> Any:
    from kaptan.dq.retention import run_retention

    return await run_retention(conn, now, job_runs_keep_days=ctx.settings.job_runs_keep_days)


#: The day, Europe/Istanbul (README "Scheduler"). Order matters only for readability.
JOBS: Final[tuple[Job, ...]] = (
    Job("issuer_profiles", job_issuer_profiles, at=time(7, 30), days="monday", timeout_s=30 * 60),
    Job("market_changes", job_market_changes, at=time(8, 20), days="daily", timeout_s=5 * 60),
    Job("universe", job_universe, at=time(8, 30), days="trading", timeout_s=10 * 60),
    Job("tedbir_sync", job_tedbir, every_min=30, days="daily", timeout_s=10 * 60),
    Job("morning_brief", job_morning_brief, at=time(8, 45), days="trading", timeout_s=5 * 60),
    Job("signal_lines", job_signal_lines, every_min=10, days="daily", timeout_s=3 * 60, own_tx=True),
    Job("cloud_sync", job_cloud_sync, every_min=10, days="daily", timeout_s=2 * 60, own_tx=True),
    Job("telegram_morning", job_telegram_morning, at=time(8, 45), days="trading", after="morning_brief", timeout_s=120),
    Job("quotes", job_quotes, every_min=4, in_session=True, timeout_s=3 * 60),
    Job("price_alerts", job_price_alerts, every_min=4, in_session=True, after="quotes", timeout_s=3 * 60, own_tx=True),
    Job("weekly_summary", job_weekly_summary, at=time(18, 0), days="friday", timeout_s=5 * 60),
    Job("learn_weekly", job_learn_weekly, at=time(18, 15), days="friday", timeout_s=20 * 60),
    Job("telegram_weekend", job_telegram_weekend, at=time(18, 30), days="trading", timeout_s=120),
    Job("fx_rates", job_fx_rates, at=time(17, 0), days="trading", timeout_s=5 * 60),
    Job("eod_prices", job_eod_prices, at=time(18, 30), days="trading", timeout_s=60 * 60),
    Job("market_prices", job_market_prices, at=time(18, 30), days="trading", after="eod_prices", timeout_s=100 * 60),
    Job("exits", job_exits, at=time(18, 30), days="trading", after="eod_prices", timeout_s=10 * 60, own_tx=True),
    Job("pnl_eod", job_pnl_eod, at=time(18, 45), days="trading", after="exits", timeout_s=10 * 60),
    Job("regime", job_regime, at=time(18, 45), days="trading", after="pnl_eod", timeout_s=5 * 60, own_tx=True),
    Job("intraday_archive", job_intraday_archive, at=time(19, 0), days="trading", timeout_s=60 * 60),
    Job("event_returns", job_event_returns, at=time(20, 0), days="trading", after="eod_prices", timeout_s=30 * 60),
    Job("learn_nightly", job_learn_nightly, at=time(20, 0), days="trading", after="event_returns", timeout_s=10 * 60),
    Job("shadow_returns", job_shadow_returns, at=time(20, 15), days="trading", timeout_s=10 * 60),
    Job("fundamentals", job_fundamentals, at=time(20, 30), days="trading", timeout_s=60 * 60),
    Job("opinions_bist", job_opinions_bist, at=time(19, 30), days="trading", timeout_s=20 * 60),
    Job("opinions_us", job_opinions_us, at=time(7, 30), days="tue_sat", timeout_s=15 * 60),
    Job("dq", job_dq, at=time(21, 0), days="trading", timeout_s=15 * 60),
    Job("audit_anchor", job_audit_anchor, at=time(23, 30), days="daily", timeout_s=10 * 60),
    Job("retention", job_retention, at=time(3, 30), days="daily", timeout_s=30 * 60),
)
BY_NAME: Final = {j.name: j for j in JOBS}


# ── when is a slot due ────────────────────────────────────────────────────────


def _trading(d: date) -> bool:
    try:
        return is_trading_day(d)
    except CalendarRangeError:
        return d.weekday() < 5


def runs_on(job: Job, d: date) -> bool:
    if job.days == "daily":
        return True
    if job.days == "monday":
        return d.weekday() == 0
    if job.days == "friday":
        return d.weekday() == 4
    if job.days == "weekdays":
        return d.weekday() < 5
    if job.days == "tue_sat":  # the mornings after a New York session
        return 1 <= d.weekday() <= 5
    return _trading(d)


def in_session(now: datetime) -> bool:
    local = now.astimezone(IST)
    d = local.date()
    if not _trading(d):
        return False
    return datetime.combine(d, SESSION_OPEN, IST) <= local < session_close(d)


def slot_of(job: Job, now: datetime) -> str | None:
    """The slot due at `now` (None: nothing to run now). Daily = "YYYY-MM-DD"; interval = "YYYY-MM-DDTHH:MM"."""
    local = now.astimezone(IST)
    d = local.date()
    if job.every_min is not None:
        if job.in_session and not in_session(now):
            return None
        if not job.in_session and not runs_on(job, d):
            return None
        minute = (local.hour * 60 + local.minute) // job.every_min * job.every_min
        return f"{d.isoformat()}T{minute // 60:02d}:{minute % 60:02d}"
    if job.at is None or not runs_on(job, d) or local.time() < job.at:
        return None
    return d.isoformat()


def slot_time(job: Job, slot: str) -> datetime:
    """The nominal start of a slot (to tell a timely run from a catch-up)."""
    if "T" in slot:
        return datetime.fromisoformat(slot).replace(tzinfo=IST)
    assert job.at is not None
    return datetime.combine(date.fromisoformat(slot), job.at, IST)


def trigger_for(job: Job, slot: str, now: datetime, grace: timedelta = timedelta(minutes=10)) -> Trigger:
    return "catchup" if now - slot_time(job, slot) > grace and job.after is None else "schedule"


def due(now: datetime, done: set[tuple[str, str]], running: set[str]) -> list[tuple[Job, str]]:
    """The (job, slot) pairs to start at `now`: slot due, not done, not running, predecessor done."""
    out: list[tuple[Job, str]] = []
    for job in JOBS:
        if job.name in running:
            continue
        slot = slot_of(job, now)
        if slot is None or (job.name, slot) in done:
            continue
        if job.after is not None and (job.after, slot) not in done:
            continue
        out.append((job, slot))
    return out


# ── the run log (ops.job_runs) ────────────────────────────────────────────────

START_SQL: Final = """
INSERT INTO ops.job_runs (job, slot, trigger, started_at) VALUES (%s, %s, %s, %s) RETURNING id
"""
FINISH_SQL: Final = """
UPDATE ops.job_runs SET finished_at = %s, ok = %s, summary = %s, error_class = %s WHERE id = %s
"""
DONE_SQL: Final = """
SELECT DISTINCT job, slot FROM ops.job_runs WHERE finished_at IS NOT NULL AND slot >= %s
"""


def jsonable(x: Any) -> Any:
    """A job's result as small JSON (dataclasses, dates, Decimals → plain values)."""
    if is_dataclass(x) and not isinstance(x, type):
        return {k: jsonable(v) for k, v in asdict(x).items()}
    if isinstance(x, list | tuple | set | frozenset):
        return [jsonable(v) for v in x]
    if isinstance(x, dict):
        return {str(k): jsonable(v) for k, v in x.items()}
    if isinstance(x, Decimal):
        return float(x)
    if isinstance(x, date | datetime):
        return x.isoformat()
    return x if isinstance(x, int | float | str | bool) or x is None else str(x)


def compact(summary: Any, limit: int = 8000) -> dict[str, Any]:
    doc = jsonable(summary)
    doc = doc if isinstance(doc, dict) else {"result": doc}
    if len(json.dumps(doc, ensure_ascii=False)) > limit:
        return {"truncated": True, "keys": sorted(doc)[:50]}
    return doc


async def done_slots(pool: Any, now: datetime) -> set[tuple[str, str]]:
    since = (now.astimezone(IST).date() - timedelta(days=1)).isoformat()
    async with pool.connection() as conn, conn.cursor() as cur:
        await cur.execute(DONE_SQL, (since,))
        return {(str(r["job"]), str(r["slot"])) for r in await cur.fetchall()}


@dataclass(slots=True)
class RunResult:
    job: str
    slot: str
    ok: bool
    summary: dict[str, Any] = field(default_factory=dict)
    error_class: str | None = None


async def run_job(
    ctx: Ctx, job: Job, slot: str, *, trigger: Trigger, now: datetime | None = None, day: date | None = None
) -> RunResult:
    """Run one job with its timeout, recording start and finish in ops.job_runs. Never raises (except
    cancellation): a failure is logged with its class and stored as ok = false."""
    started = now or datetime.now(UTC)
    run_day = day or (date.fromisoformat(slot[:10]))
    async with ctx.pool.connection() as conn:
        cur = await conn.execute(START_SQL, (job.name, slot, trigger, datetime.now(UTC)))
        row = await cur.fetchone()
        run_id = int(row["id"])
        await conn.commit()
    result = RunResult(job.name, slot, ok=False)
    try:
        async with ctx.pool.connection() as conn:
            summary = await asyncio.wait_for(job.fn(conn, ctx, run_day, started), timeout=job.timeout_s)
            if not job.own_tx:
                await conn.commit()
        result.ok, result.summary = True, compact(summary)
        log.info("job %s [%s] ok", job.name, slot)
    except asyncio.CancelledError:
        result.error_class = "CancelledError"
        await _finish(ctx, run_id, result)
        raise
    except Exception as exc:  # one job's failure must never stop the scheduler or the others
        result.error_class = type(exc).__name__
        log.error("job %s [%s] failed: %s", job.name, slot, result.error_class)
    await _finish(ctx, run_id, result)
    return result


async def _finish(ctx: Ctx, run_id: int, result: RunResult) -> None:
    try:
        async with ctx.pool.connection() as conn:
            await conn.execute(
                FINISH_SQL, (datetime.now(UTC), result.ok, Jsonb(result.summary), result.error_class, run_id)
            )
            await conn.commit()
    except Exception as exc:
        log.error("job %s: run log not updated: %s", result.job, type(exc).__name__)


# ── the loop ──────────────────────────────────────────────────────────────────


async def tick(ctx: Ctx, now: datetime, running: dict[str, asyncio.Task[RunResult]]) -> list[tuple[Job, str]]:
    """Start every due job as its own task; returns what was started."""
    for name in [n for n, t in running.items() if t.done()]:
        running.pop(name)
    started = due(now, await done_slots(ctx.pool, now), set(running))
    for job, slot in started:
        trig = trigger_for(job, slot, now)
        running[job.name] = asyncio.create_task(run_job(ctx, job, slot, trigger=trig), name=f"job-{job.name}")
    return started


async def _wait(stop: asyncio.Event, seconds: float) -> None:
    with contextlib.suppress(TimeoutError):
        await asyncio.wait_for(stop.wait(), timeout=seconds)


def make_ctx(settings: Settings, pool: Any, redis: Any) -> Ctx:
    from kaptan.prices.http import make_http_client

    return Ctx(settings=settings, pool=pool, redis=redis, http=make_http_client)


async def run_worker(settings: Settings, stop: asyncio.Event | None = None) -> int:
    """The scheduler loop until `stop`; jobs in flight finish (or hit their timeout / the drain timeout)."""
    stop = stop or asyncio.Event()
    pool = create_pool(settings.database_url.get_secret_value(), min_size=1, max_size=6)
    await pool.open(wait=True)
    redis = aioredis.from_url(settings.redis_url.get_secret_value(), decode_responses=True)
    ctx = make_ctx(settings, pool, redis)
    running: dict[str, asyncio.Task[RunResult]] = {}
    # phone/e-mail alerts: one long-running side task, only here (one replica, behind the leader lock)
    alert_task = asyncio.create_task(run_alert_watch(settings, pool, redis, stop), name="alert-watch")
    # Telegram: long polling for the buttons + the half-minute tick (instant messages, "was off" message)
    telegram_task = asyncio.create_task(run_telegram(settings, pool, redis, stop), name="telegram")
    try:
        log.info("scheduler started: %d jobs, Europe/Istanbul", len(JOBS))
        while not stop.is_set():
            try:
                await tick(ctx, datetime.now(UTC), running)
            except Exception as exc:  # the database may be away for a moment: try again next tick
                log.warning("scheduler tick failed: %s", type(exc).__name__)
            await _wait(stop, TICK_S)
        if running:
            log.info("draining %d running job(s)", len(running))
            await asyncio.gather(*running.values(), return_exceptions=True)
    finally:
        alert_task.cancel()
        telegram_task.cancel()
        await asyncio.gather(alert_task, telegram_task, return_exceptions=True)
        for task in running.values():
            task.cancel()
        await asyncio.gather(*running.values(), return_exceptions=True)
        await redis.aclose()
        await pool.close()
    return 0


# ── CLI ───────────────────────────────────────────────────────────────────────


def describe(job: Job) -> str:
    when = f"{job.at:%H:%M}" if job.at else f"every {job.every_min} min"
    scope = "in session" if job.in_session else job.days
    extra = f", after {job.after}" if job.after else ""
    return f"{job.name:18s} {when:14s} {scope}{extra}"


async def run_one(settings: Settings, name: str, day: date | None) -> RunResult:
    job = BY_NAME[name]
    now = datetime.now(UTC)
    run_day = day or istanbul_date(now)
    if day is not None and day != istanbul_date(now):
        now = datetime.combine(day, job.at or time(12, 0), IST)  # the job's own time on that day
    pool = create_pool(settings.database_url.get_secret_value(), min_size=1, max_size=3)
    await pool.open(wait=True)
    redis = aioredis.from_url(settings.redis_url.get_secret_value(), decode_responses=True)
    try:
        slot = run_day.isoformat() if job.every_min is None else f"{run_day.isoformat()}T{now.astimezone(IST):%H:%M}"
        return await run_job(make_ctx(settings, pool, redis), job, slot, trigger="manual", now=now, day=run_day)
    finally:
        await redis.aclose()
        await pool.close()


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="python -m kaptan.workers.scheduler", description="KAPtan scheduler")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("list", help="show the job table")
    r = sub.add_parser("run", help="run one job now (recorded as trigger=manual)")
    r.add_argument("job", choices=sorted(BY_NAME))
    r.add_argument("--day", type=date.fromisoformat, default=None, help="YYYY-MM-DD (default: today, Istanbul)")
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.cmd is None:
        return run_worker_process("scheduler", run_worker)
    if args.cmd == "list":
        for job in JOBS:
            print(describe(job))
        return 0
    try:
        settings = get_settings()
    except ConfigError as exc:
        print(exc, file=sys.stderr)
        return 2
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    result = run(run_one(settings, args.job, args.day))
    print(json.dumps(jsonable(result), ensure_ascii=False, indent=1))
    return 0 if result.ok else 1


if __name__ == "__main__":
    sys.exit(main())
