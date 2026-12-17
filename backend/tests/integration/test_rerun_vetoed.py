"""`python -m kaptan.ops.rerun`: an E1/E2 run that R03 vetoed before the exemption is put back on the agent feed.

The same path as the dead-letter re-drive (kaptan.ops.dlq): the feed row is reset, the index goes back on the
stream, and the worker checks scope, window, caps and the pre-gate again. Nothing else is touched or invented.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timedelta
from typing import Any

import pytest
import redis.asyncio as aioredis
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from kaptan.agents.feed import AgentFeed, FeedConfig
from kaptan.agents.feed_run import LiveResult, run_id_for
from kaptan.clock import istanbul_date
from kaptan.db import DictConn, connect
from kaptan.ingest.publish import AGENT_STREAM
from kaptan.ops import rerun
from kaptan.prices.calendar import IST
from kaptan.settings import Settings
from tests.integration.test_feed import NOW, FakeRunner, add_disclosure, feed_db, feed_row
from tests.integration.test_feed import redis as feed_redis

pytestmark = pytest.mark.integration
__all__ = ["feed_db", "feed_redis"]

R03 = "R03_UNIVERSE: hisse evren dışında — sert veto"
RUN_SQL = """
INSERT INTO trading.agent_runs (run_id, disclosure_index, ticker, company_name, event_type, kind, status, outcome,
  mode, run_set, strategy_version, started_at, finished_at, explain)
VALUES (%s, %s, 'ZZRUN', 'Test A.Ş.', %s, 'pregate_veto', 'completed', 'PREGATE_VETO', 'paper', 'live', 'v1',
  %s, %s, %s)
"""
FEED_SQL = """
INSERT INTO ops.agent_feed (disclosure_index, status, run_id, seen_at, started_at, finished_at, attempts, updated_at)
VALUES (%s, 'done', %s, %s, %s, %s, 1, %s)
"""
CKPT_SQL = """
INSERT INTO agent_ckpt.checkpoints (thread_id, checkpoint_ns, checkpoint_id, type, checkpoint, metadata)
VALUES (%s, '', 'c1', 'json', '{}'::jsonb, '{}'::jsonb) ON CONFLICT DO NOTHING
"""


class RerunRunner(FakeRunner):
    """FakeRunner that also rewrites the run row the way run_disclosure does (E1/E2 pass R03 now)."""

    async def __call__(self, conn: Any, index: int, now: datetime) -> LiveResult:
        result = await super().__call__(conn, index, now)
        async with conn.transaction():
            await conn.execute(
                "UPDATE trading.agent_runs SET outcome = 'NO_TRADE', kind = 'no_trade' WHERE run_id = %s",
                (run_id_for(index),),
            )
        return result


@pytest.fixture
async def redis(feed_redis: aioredis.Redis) -> AsyncIterator[aioredis.Redis]:
    yield feed_redis


async def _vetoed(pool: AsyncConnectionPool[DictConn], route: str, reasons: list[str], *, ckpt: bool = False) -> int:
    idx = await add_disclosure(pool, route=route, subject="Pay Alım Satım Bildirimi", ticker="ZZRUN")
    rid = run_id_for(idx)
    explain: dict[str, Any] = {"pre_gate": {"passed": False, "reasons": reasons}}
    async with pool.connection() as conn:
        await conn.execute(RUN_SQL, (rid, idx, route, NOW, NOW, Jsonb(explain)))
        await conn.execute(FEED_SQL, (idx, rid, NOW, NOW, NOW, NOW))
        if ckpt:
            await conn.execute(CKPT_SQL, (rid,))
        await conn.commit()
    return idx


async def _count_ckpt(pool: AsyncConnectionPool[DictConn], rid: str) -> int:
    async with pool.connection() as conn, conn.cursor() as cur:
        await cur.execute("SELECT count(*) AS n FROM agent_ckpt.checkpoints WHERE thread_id = %s", (rid,))
        row = await cur.fetchone()
    return int(row["n"]) if row else 0


async def test_only_today_s_r03_vetoed_e1_e2_runs_are_chosen_and_put_back(
    feed_db: AsyncConnectionPool[DictConn], redis: aioredis.Redis, migrated: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    # NOW is the wall clock: between 18:30 and 19:15 Istanbul the evening price wait (kaptan.agents.price_wait,
    # tested on its own) would defer these rows. This test is about the re-run, so that wait is switched off.
    async def no_wait(*_args: Any) -> bool:
        return False

    monkeypatch.setattr("kaptan.agents.feed.waits_for_close", no_wait)
    e2 = await _vetoed(feed_db, "E2", [R03, "LLM çağrısı yapılmadı"], ckpt=True)
    e1 = await _vetoed(feed_db, "E1", [R03])
    e3 = await _vetoed(feed_db, "E3", [R03])  # E3 outside the universe stays vetoed
    r04 = await _vetoed(feed_db, "E2", ["R04_RESTRICTED: tedbirli hisse"])  # another rule: not R03's doing
    day = istanbul_date(NOW)
    ok = RerunRunner(llm_calls=0)
    feed = AgentFeed(feed_db, redis, ok, FeedConfig(block_ms=100), now=lambda: NOW)
    await feed.ensure_group()

    conn = await connect(migrated.database_url.get_secret_value())
    try:
        chosen = await rerun.vetoed(conn, day)
        picked = {c.index for c in chosen}
        assert {e1, e2} <= picked and not {e3, r04} & picked
        assert all(c.route in ("E1", "E2") for c in chosen)
        assert not {e1, e2} & {c.index for c in await rerun.vetoed(conn, day - timedelta(days=1))}
        dry = await rerun.requeue(conn, redis, [c for c in chosen if c.index in (e1, e2)], dry_run=True)
        assert {d.index for d in dry} == {e1, e2}
        row = await feed_row(feed_db, e2)
        assert row is not None and row["status"] == "done"  # a dry run changes nothing
        done = await rerun.requeue(conn, redis, [c for c in chosen if c.index in (e1, e2)])
    finally:
        await conn.close()

    assert {d.index for d in done} == {e1, e2}
    row = await feed_row(feed_db, e2)
    assert row is not None and (row["status"], row["attempts"], row["reason"]) == ("awaiting_text", 0, "rerun")
    assert await _count_ckpt(feed_db, run_id_for(e2)) == 0  # a finished thread would otherwise be read back as is
    tail = [fields for _id, fields in (await redis.xrange(AGENT_STREAM))[-2:]]
    assert {f["disclosure_index"] for f in tail} == {str(e1), str(e2)} and {f["stage"] for f in tail} == {"rerun"}

    handled = await feed.read_new(block_ms=200)
    assert sorted(h.index for h in handled) == sorted([e1, e2]) and sorted(ok.calls) == sorted([e1, e2])

    conn = await connect(migrated.database_url.get_secret_value())
    try:  # idempotent: once re-run, the rows are not chosen again
        assert not {e1, e2} & {c.index for c in await rerun.vetoed(conn, day)}
    finally:
        await conn.close()


FAILED_RUN_SQL = """
INSERT INTO trading.agent_runs (run_id, disclosure_index, ticker, company_name, event_type, kind, status, outcome,
  mode, run_set, strategy_version, started_at, finished_at, explain)
VALUES (%s, %s, 'ZZRUN', 'Test A.Ş.', %s, %s, 'completed', %s, 'paper', 'live', 'v1', %s, %s, %s)
"""


def _trace(*rows: tuple[str, str]) -> dict[str, Any]:
    return {"rule_decision": {"trace": [{"rule": r, "passed": False, "observed": o} for r, o in rows]}}


async def _ended(pool: AsyncConnectionPool[DictConn], route: str, outcome: str, explain: dict[str, Any]) -> int:
    idx = await add_disclosure(pool, route=route, subject="Payların Geri Alınmasına İlişkin Bildirim", ticker="ZZRUN")
    rid = run_id_for(idx)
    async with pool.connection() as conn:
        await conn.execute(FAILED_RUN_SQL, (rid, idx, route, outcome.lower(), outcome, NOW, NOW, Jsonb(explain)))
        await conn.execute(FEED_SQL, (idx, rid, NOW, NOW, NOW, NOW))
        await conn.commit()
    return idx


async def test_failed_chooses_runs_a_failed_agent_or_a_missing_input_stopped(
    feed_db: AsyncConnectionPool[DictConn], migrated: Settings
) -> None:
    agent = await _ended(feed_db, "E1", "HOLD", _trace(("HOLD.agent_failed", "evidence")))
    leak = await _ended(feed_db, "E1", "NO_TRADE", _trace(("LEAK.ret5d", "bilinmiyor"), ("EDGE.edge_cost", "1,3×")))
    missing_edge = await _ended(feed_db, "E2", "HOLD", _trace(("EDGE.edge_cost", "bilinmiyor")))
    r05 = {"risk_checks": [{"rule_code": "R05", "outcome": "reject"}], **_trace(("LEAK.ret5d", "+%1,0"))}
    gate = await _ended(feed_db, "E2", "NO_TRADE", r05)
    edge = await _ended(feed_db, "E1", "NO_TRADE", _trace(("EDGE.edge_cost", "0,4×")))  # a real "no"
    abstain = await _ended(feed_db, "E2", "HOLD", _trace(("HOLD.agent_abstain", "reader")))  # the model said so
    e3 = await _ended(feed_db, "E3", "HOLD", _trace(("HOLD.agent_failed", "reader")))
    day = istanbul_date(NOW)
    conn = await connect(migrated.database_url.get_secret_value())
    try:
        picked = {c.index for c in await rerun.vetoed(conn, day, failed=True)}
        assert {agent, leak, missing_edge, gate} <= picked and not {edge, abstain, e3} & picked
        assert not {agent, leak, missing_edge, gate} & {c.index for c in await rerun.vetoed(conn, day)}
    finally:
        await conn.close()


def test_the_cli_needs_a_day_or_indices() -> None:
    args = rerun.parse_args(["--day", "2026-12-01", "--dry-run"])
    assert str(args.day) == "2026-12-01" and args.dry_run and not args.failed
    assert rerun.parse_args(["--day", "2026-12-01", "--failed"]).failed
    with pytest.raises(SystemExit):
        rerun.parse_args([])


def test_a_run_whose_entry_window_has_closed_is_not_put_back() -> None:
    # 2026-12-02 13:16: 19 of 12-01's runs were re-queued after their window (12-02's auction) had closed and only
    # turned from done into expired_unrun. They are now left as they are and named.
    evening = datetime(2027, 2, 1, 18, 40, tzinfo=IST)  # Monday: window until Tuesday's auction
    row = rerun.Vetoed(1, "run-live-1", "E1", "ABC", evening)
    assert rerun.window_open([row], evening + timedelta(hours=2)) == ([row], [])
    assert rerun.window_open([row], evening + timedelta(days=1)) == ([], [row])


async def test_failed_already_caught_runs_keep_their_existing_late_window(
    feed_db: AsyncConnectionPool[DictConn], migrated: Settings
) -> None:
    idx = await _ended(feed_db, "E1", "HOLD", _trace(("EDGE.edge_cost", "bilinmiyor")))
    published = datetime(2027, 2, 1, 8, 57, tzinfo=IST)
    caught = datetime(2027, 2, 1, 12, 51, tzinfo=IST)
    async with feed_db.connection() as conn:
        await conn.execute(
            "UPDATE core.disclosures SET published_at=%s, available_at=%s, first_seen_at=%s WHERE disclosure_index=%s",
            (published, caught, caught, idx),
        )
        await conn.execute("UPDATE ops.agent_feed SET late_at=%s WHERE disclosure_index=%s", (caught, idx))
        await conn.commit()
    conn = await connect(migrated.database_url.get_secret_value())
    try:
        rows = [row for row in await rerun.vetoed(conn, published.date(), failed=True) if row.index == idx]
        assert len(rows) == 1
        assert rerun.window_open(rows, caught) == (rows, [])
        assert rerun.window_open(rows, caught + timedelta(days=1)) == (rows, [])
        assert rerun.window_open(rows, caught + timedelta(days=2)) == ([], rows)
        assert rerun.window_open(rows, caught - timedelta(minutes=1)) == ([], rows)
        await conn.execute("UPDATE ops.agent_feed SET late_at=NULL WHERE disclosure_index=%s", (idx,))
        await conn.commit()
        normal = [row for row in await rerun.vetoed(conn, published.date(), failed=True) if row.index == idx]
        assert rerun.window_open(normal, caught) == ([], normal)
    finally:
        await conn.close()
