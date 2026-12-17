"""Re-run E1/E2 disclosures that R03 (the universe) vetoed before E1/E2 became exempt (kaptan.risk.universe_exempt).

    uv run python -m kaptan.ops.rerun --day 2026-12-01 --dry-run    # list what would be re-run
    uv run python -m kaptan.ops.rerun --day 2026-12-01              # or --index 1704876 [--index ...]

Chosen: a live run that ended PREGATE_VETO with an R03 reason, whose stored route is E1 or E2, that has no
approval card, published on the Istanbul `--day` (or the given indices, same conditions). Each one takes the
dead-letter re-drive path (kaptan.ops.dlq): its `ops.agent_feed` row is reset (`awaiting_text`, attempts 0,
reason `rerun`), its finished LangGraph thread is deleted (with CHECKPOINTER=postgres the finished thread would
otherwise be read back unchanged) and the index goes back on the agent stream (stage `rerun`). The worker then
treats it like a new entry: scope, entry window, caps and every rule are checked again, so a run may still end
in HOLD / NO_TRADE; nothing is written as a result here. Once re-run, a row is no longer an R03 veto, so running
this again chooses nothing (no second card, no second message). Exit codes: 0 done, 1 nothing matched, 2 config.

`--failed` chooses instead the E1/E2 live runs (no approval card) that a fixable failure stopped: a HOLD because
an agent got no valid model answer (`HOLD.agent_failed`), a missing input (`LEAK.ret5d` unknown: no XU100 / share
close yet; `EDGE.edge_cost` unknown: missing price or event evidence), or an R05 reject (fewer than 5 precedents
or an unverified cited ID). A model's abstention or a
measured "no" (edge, size, insider role…) is not chosen. Such a run that fails the same way again can be chosen again.

A chosen run whose entry window has already closed (kaptan.agents.feed_queue) is not put back: the worker could only
end it `expired_unrun`, which hides the run it had. An already caught-up run keeps its existing late flag and uses
the late lookback instead, just like the feed. This never enables late mode for an on-time run.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Final

import redis.asyncio as aioredis

from kaptan.agents.feed_queue import entry_window_open
from kaptan.agents.late_window import in_lookback
from kaptan.api.loop import run
from kaptan.db import connect
from kaptan.ingest.publish import AGENT_STREAM, AGENT_STREAM_MAXLEN
from kaptan.risk.universe_exempt import UNIVERSE_EXEMPT_EVENTS
from kaptan.settings import ConfigError, Settings, get_settings
from kaptan.text.turkish import IST

STAGE: Final = "rerun"
CKPT_TABLES: Final = ("checkpoint_writes", "checkpoint_blobs", "checkpoints")
CHOOSE_SQL: Final = """
SELECT f.disclosure_index, f.run_id, d.subject_route, d.primary_ticker, d.published_at, f.late_at
  FROM ops.agent_feed f
  JOIN core.disclosures d ON d.disclosure_index = f.disclosure_index
  JOIN trading.agent_runs a ON a.run_id = f.run_id
 WHERE f.status = 'done' AND a.outcome = 'PREGATE_VETO' AND a.run_set = 'live'
   AND d.subject_route = ANY(%(routes)s)
   AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(a.explain->'pre_gate'->'reasons', '[]'::jsonb)) r
                WHERE r LIKE 'R03%%')
   AND NOT EXISTS (SELECT 1 FROM trading.approvals p WHERE p.run_id = f.run_id)
   AND (%(start)s::timestamptz IS NULL OR (d.published_at >= %(start)s AND d.published_at < %(end)s))
   AND (%(indices)s::bigint[] IS NULL OR f.disclosure_index = ANY(%(indices)s))
 ORDER BY d.published_at, f.disclosure_index
"""
RESET_SQL: Final = """
UPDATE ops.agent_feed SET status = 'awaiting_text', attempts = 0, reason = 'rerun', updated_at = %s
 WHERE disclosure_index = %s AND status = 'done'
"""
#: The R03 clause of CHOOSE_SQL swapped for the fixable failures `--failed` re-runs.
R03_CLAUSE: Final = """a.outcome = 'PREGATE_VETO' AND a.run_set = 'live'
   AND d.subject_route = ANY(%(routes)s)
   AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(a.explain->'pre_gate'->'reasons', '[]'::jsonb)) r
                WHERE r LIKE 'R03%%')"""
FAILED_CLAUSE: Final = """a.outcome IN ('HOLD', 'NO_TRADE') AND a.run_set = 'live'
   AND d.subject_route = ANY(%(routes)s)
   AND (EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(a.explain->'rule_decision'->'trace', '[]'::jsonb)) t
                 WHERE t->>'rule' = 'HOLD.agent_failed'
                    OR (t->>'rule' IN ('LEAK.ret5d', 'EDGE.edge_cost') AND t->>'observed' = 'bilinmiyor'))
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(a.explain->'risk_checks', '[]'::jsonb)) c
                    WHERE c->>'rule_code' = 'R05' AND c->>'outcome' = 'reject'))"""
CHOOSE_FAILED_SQL: Final = CHOOSE_SQL.replace(R03_CLAUSE, FAILED_CLAUSE)
CKPT_EXISTS_SQL: Final = "SELECT to_regclass('agent_ckpt.checkpoints') IS NOT NULL AS ok"


@dataclass(frozen=True, slots=True)
class Vetoed:
    index: int
    run_id: str
    route: str
    ticker: str
    published_at: datetime
    late_at: datetime | None = None


async def _rows(conn: Any, sql: str, params: Any) -> list[dict[str, Any]]:
    async with conn.cursor() as cur:
        await cur.execute(sql, params)
        return [dict(r) for r in await cur.fetchall()]


async def vetoed(
    conn: Any, day: date | None, indices: Sequence[int] | None = None, *, failed: bool = False
) -> list[Vetoed]:
    """The R03-vetoed (`failed`: fixably failed) E1/E2 live runs of `day` (Istanbul) and/or `indices`, oldest first."""
    start = None if day is None else datetime.combine(day, time(0), IST)
    params = {
        "routes": sorted(UNIVERSE_EXEMPT_EVENTS),
        "start": start,
        "end": None if start is None else start + timedelta(days=1),
        "indices": None if indices is None else list(indices),
    }
    rows = await _rows(conn, CHOOSE_FAILED_SQL if failed else CHOOSE_SQL, params)
    await conn.commit()
    return [
        Vetoed(
            int(r["disclosure_index"]),
            str(r["run_id"]),
            str(r["subject_route"]),
            str(r["primary_ticker"]),
            r["published_at"],
            r["late_at"],
        )
        for r in rows
    ]


def window_open(chosen: Sequence[Vetoed], now: datetime) -> tuple[list[Vetoed], list[Vetoed]]:
    """Use the feed's original window, or its already established late lookback."""
    open_rows: list[Vetoed] = []
    for v in chosen:
        if v.late_at is None:
            allowed = entry_window_open(v.published_at, now)
        else:
            allowed = v.late_at <= now and in_lookback(v.published_at, now)
        if allowed:
            open_rows.append(v)
    return open_rows, [v for v in chosen if v not in open_rows]


async def requeue(conn: Any, redis: Any, chosen: Sequence[Vetoed], *, dry_run: bool = False) -> list[Vetoed]:
    """Reset each chosen row and put it back on the agent stream; returns the ones put back."""
    if dry_run:
        return list(chosen)
    now = datetime.now(UTC)
    done: list[Vetoed] = []
    ckpt = (await _rows(conn, CKPT_EXISTS_SQL, ()))[0]["ok"]
    await conn.commit()  # each reset below is its own transaction, not a savepoint of this read
    for v in chosen:
        async with conn.transaction():
            reset = await conn.execute(RESET_SQL, (now, v.index))
            if reset.rowcount != 1:
                continue  # the worker took it meanwhile: leave it alone
            if ckpt:
                for table in CKPT_TABLES:  # constant table names; the id is a bound parameter
                    await conn.execute(f"DELETE FROM agent_ckpt.{table} WHERE thread_id = %s", (v.run_id,))  # noqa: S608
        fields = {"disclosure_index": str(v.index), "stage": STAGE}
        await redis.xadd(AGENT_STREAM, fields, maxlen=AGENT_STREAM_MAXLEN, approximate=True)
        done.append(v)
    return done


async def main_async(settings: Settings, args: argparse.Namespace) -> int:
    redis = aioredis.from_url(settings.redis_url.get_secret_value(), decode_responses=True)
    conn = await connect(settings.database_url.get_secret_value())
    try:
        chosen, closed = window_open(await vetoed(conn, args.day, args.index, failed=args.failed), datetime.now(UTC))
        done = await requeue(conn, redis, chosen, dry_run=args.dry_run)
    finally:
        await conn.close()
        await redis.aclose()
    for v in closed:
        print(f"{v.index}  {v.ticker:6s} {v.route}  window closed, left as it is")
    for v in done:
        print(f"{v.index}  {v.ticker:6s} {v.route}  published {v.published_at.astimezone(IST):%Y-%m-%d %H:%M}")
    verb = "would re-run" if args.dry_run else "re-run queued"
    print(f"{len(done)} {verb}")
    return 0 if done else 1


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="python -m kaptan.ops.rerun", description=__doc__.split("\n\n")[0])
    p.add_argument("--day", type=date.fromisoformat, default=None, help="Istanbul publication day, YYYY-MM-DD")
    p.add_argument("--index", type=int, action="append", help="a disclosure index (repeatable)")
    p.add_argument("--dry-run", action="store_true", help="list, change nothing")
    p.add_argument("--failed", action="store_true", help="re-run fixable failures (agent failed, unknown input, R05)")
    args = p.parse_args(argv)
    if args.day is None and not args.index:
        p.error("give --day or at least one --index")
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        settings = get_settings()
    except ConfigError as exc:
        print(exc, file=sys.stderr)
        return 2
    return run(main_async(settings, args))


if __name__ == "__main__":
    sys.exit(main())
