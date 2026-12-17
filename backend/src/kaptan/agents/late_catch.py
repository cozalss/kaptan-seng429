"""Geç yakalama (late catch-up, 2026-12-02, kullanıcı kararı, test edilmedi): E1/E2 notices whose §5 entry window
passed only because KAPtan was off or behind still get checked, and proposed at the next executable price.

On the worker's start and on every minute sweep (kaptan.agents.feed) `catch_up` picks the live E1/E2 rows that
ended `window_closed` (arrived after the window) or `expired_unrun` (waited past it: caps, quota, a missing close,
an interrupted run, a re-run queued too late), published inside the lookback (kaptan.agents.late_window: since the
previous trading session) that have no proposal. A Tatil modu hold (`paused`) is the person's own choice and is
not caught up. Completed strategy passes held by R11 specifically for a delayed KAP arrival also qualify.
Each row becomes `deferred` with reason `late_catch` and `late_at` = now; a finished LangGraph thread
of an earlier run is deleted (as kaptan.ops.rerun does), so the run starts fresh. From there it takes the normal
path (caps, money, pause, pre-gate, every rule); only the entry differs (kaptan.sizing.late_entry) and
LATE.price_ran (kaptan.rules.late) applies.

Idempotent: `late_at` is set once and never cleared, so a row is caught up at most once; a second start or sweep
finds nothing new, and the run's card (and so its Telegram message) is made once.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Final

from kaptan.agents.late_window import LATE_CATCH, LateCatch, lookback_start
from kaptan.risk.universe_exempt import UNIVERSE_EXEMPT_EVENTS

log = logging.getLogger("kaptan.agents.late_catch")

#: Feed endings a missed window leaves behind; `paused` (Tatil modu) is the person's own hold.
MISSED_STATUSES: Final = ("window_closed", "expired_unrun", "done")
NOT_CAUGHT_REASONS: Final = ("paused",)
CKPT_TABLES: Final = ("checkpoint_writes", "checkpoint_blobs", "checkpoints")

CANDIDATES_SQL: Final = """
SELECT f.disclosure_index
  FROM ops.agent_feed f
  JOIN core.disclosures d ON d.disclosure_index = f.disclosure_index
 WHERE f.status = ANY(%(statuses)s) AND f.late_at IS NULL
   AND (f.status <> 'done' OR EXISTS (
        SELECT 1 FROM trading.agent_runs a WHERE a.run_id = f.run_id
          AND a.run_set = 'live' AND a.status = 'completed' AND a.outcome = 'NO_TRADE'
          AND a.explain->'rule_decision'->>'outcome' = 'PROPOSE'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(a.explain->'risk_checks', '[]'::jsonb)) c
                       WHERE c->>'rule_code' = 'R11' AND c->>'outcome' = 'hold'
                         AND c->>'detail_tr' LIKE 'KAP gecikmesi %%')))
   AND coalesce(f.reason, '') <> ALL(%(not_reasons)s)
   AND d.origin = 'kap' AND d.ingest_source <> 'backfill' AND coalesce(d.reason, '') <> 'CORR'
   AND d.subject_route = ANY(%(routes)s) AND d.primary_ticker IS NOT NULL
   AND d.published_at >= %(since)s AND d.published_at <= %(now)s
   AND NOT EXISTS (SELECT 1 FROM trading.approvals p WHERE p.run_id = 'run-live-' || f.disclosure_index)
   AND NOT EXISTS (SELECT 1 FROM trading.agent_runs a
                    WHERE a.run_id = 'run-live-' || f.disclosure_index AND a.outcome = 'PROPOSE')
 ORDER BY d.published_at, f.disclosure_index
"""
MARK_SQL: Final = """
UPDATE ops.agent_feed SET status = 'deferred', reason = %(reason)s, late_at = %(now)s, attempts = 0,
       updated_at = %(now)s
 WHERE disclosure_index = %(idx)s AND status = ANY(%(statuses)s) AND late_at IS NULL
RETURNING run_id
"""
CKPT_EXISTS_SQL: Final = "SELECT to_regclass('agent_ckpt.checkpoints') IS NOT NULL AS ok"
LATE_OF_SQL: Final = """
SELECT f.late_at, d.published_at, least(coalesce(d.first_seen_at, f.seen_at), f.seen_at) AS seen_at
  FROM ops.agent_feed f JOIN core.disclosures d ON d.disclosure_index = f.disclosure_index
 WHERE f.disclosure_index = %s
"""


async def _rows(conn: Any, sql: str, params: Any) -> list[dict[str, Any]]:
    async with conn.cursor() as cur:
        await cur.execute(sql, params)
        return [dict(r) for r in await cur.fetchall()]


async def candidates(conn: Any, now: datetime) -> list[int]:
    """Missed E1/E2 notices inside the lookback that may be caught up (oldest first)."""
    params = {
        "statuses": list(MISSED_STATUSES),
        "not_reasons": list(NOT_CAUGHT_REASONS),
        "routes": sorted(UNIVERSE_EXEMPT_EVENTS),
        "since": lookback_start(now),
        "now": now,
    }
    return [int(r["disclosure_index"]) for r in await _rows(conn, CANDIDATES_SQL, params)]


async def catch_up(conn: Any, now: datetime) -> tuple[int, ...]:
    """Mark every candidate late (`deferred`, `late_catch`); returns the indices marked by this call."""
    found = await candidates(conn, now)
    await conn.commit()
    if not found:
        return ()
    ckpt = bool((await _rows(conn, CKPT_EXISTS_SQL, ()))[0]["ok"])
    await conn.commit()
    marked: list[int] = []
    for idx in found:
        async with conn.transaction():
            params = {"idx": idx, "now": now, "reason": LATE_CATCH, "statuses": list(MISSED_STATUSES)}
            rows = await _rows(conn, MARK_SQL, params)
            if not rows:
                continue  # taken meanwhile: leave it
            run_id = rows[0]["run_id"]
            if ckpt and run_id:  # an earlier run's finished thread would otherwise be read back unchanged
                for table in CKPT_TABLES:  # constant table names; the id is a bound parameter
                    await conn.execute(f"DELETE FROM agent_ckpt.{table} WHERE thread_id = %s", (run_id,))  # noqa: S608
        marked.append(idx)
    if marked:
        log.info("late catch-up: %d missed E1/E2 notices queued (%s)", len(marked), ", ".join(map(str, marked)))
    return tuple(marked)


async def late_of(conn: Any, index: int) -> LateCatch | None:
    """The late-mode facts of a feed row that catch-up took; None for an on-time row."""
    rows = await _rows(conn, LATE_OF_SQL, (index,))
    if not rows or rows[0]["late_at"] is None:
        return None
    r = rows[0]
    return LateCatch(published_at=r["published_at"], seen_at=r["seen_at"], caught_at=r["late_at"])
