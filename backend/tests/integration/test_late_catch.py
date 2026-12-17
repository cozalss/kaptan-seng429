"""Geç yakalama against Postgres + Redis: which missed rows are caught up, once, and how they then run."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timedelta
from typing import Any

import pytest
import redis.asyncio as aioredis
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from kaptan.agents.feed import AgentFeed, FeedConfig
from kaptan.agents.late_catch import catch_up, late_of
from kaptan.agents.late_window import LATE_CATCH, LATE_LOOKBACK_GONE
from kaptan.db import DictConn
from kaptan.prices.calendar import IST
from tests.integration.test_feed import (
    FakeRunner,
    add_disclosure,
    feed_db,  # noqa: F401 - pytest fixture
    feed_row,
    redis,  # noqa: F401 - pytest fixture
)

pytestmark = pytest.mark.integration

Pool = AsyncConnectionPool[DictConn]
MON_0857 = datetime(2027, 2, 1, 8, 57, tzinfo=IST)  # entry: Monday's auction, window shut at 09:55
MON_1251 = datetime(2027, 2, 1, 12, 51, tzinfo=IST)  # the PC came up
WED_1200 = datetime(2027, 2, 3, 12, 0, tzinfo=IST)  # Monday is two sessions back: outside the lookback


@pytest.fixture(autouse=True)
async def clean_slate(feed_db: Pool) -> AsyncIterator[None]:  # noqa: F811
    async with feed_db.connection() as conn:
        await conn.execute("DELETE FROM ops.agent_feed WHERE status IN ('deferred', 'awaiting_text', 'running')")
        await conn.execute("UPDATE ops.agent_feed SET late_at = '2000-01-01' WHERE late_at IS NULL")
        await conn.execute("UPDATE ops.agent_feed SET started_at = '2000-01-01' WHERE started_at IS NOT NULL")
        await conn.commit()
    yield


async def missed(pool: Pool, *, route: str = "E2", pub: datetime = MON_0857, status: str = "window_closed",
                 reason: str = "arrived_after_window", seen: datetime = MON_1251) -> int:  # fmt: skip
    idx = await add_disclosure(pool, route=route, pub=pub)
    async with pool.connection() as conn:
        await conn.execute(
            "INSERT INTO ops.agent_feed (disclosure_index, status, reason, seen_at, updated_at)"
            " VALUES (%s, %s, %s, %s, %s)",
            (idx, status, reason, seen, seen),
        )
        await conn.execute(  # KAPtan was off: the poller first saw it when the PC came up
            "UPDATE core.disclosures SET first_seen_at = %s, available_at = %s WHERE disclosure_index = %s",
            (seen, seen, idx),
        )
        await conn.commit()
    return idx


def feed_at(pool: Pool, redis: aioredis.Redis, now: datetime, runner: Any) -> AgentFeed:  # noqa: F811
    return AgentFeed(pool, redis, runner, FeedConfig(block_ms=50), now=lambda: now)


async def test_catch_up_takes_missed_e1_e2_once(feed_db: Pool) -> None:  # noqa: F811
    closed = await missed(feed_db)
    waited = await missed(feed_db, route="E1", status="expired_unrun", reason="hourly_cap")
    paused = await missed(feed_db, status="expired_unrun", reason="paused")
    e3 = await missed(feed_db, route="E3")
    old = await missed(feed_db, pub=MON_0857 - timedelta(days=4))  # Thursday before: outside the lookback

    async with feed_db.connection() as conn:
        first = await catch_up(conn, MON_1251)
        second = await catch_up(conn, MON_1251 + timedelta(minutes=1))

    assert set(first) == {closed, waited} and second == ()
    for idx in (closed, waited):
        row = await feed_row(feed_db, idx)
        assert row is not None and (row["status"], row["reason"], row["attempts"]) == ("deferred", LATE_CATCH, 0)
    for idx in (paused, e3, old):
        row = await feed_row(feed_db, idx)
        assert row is not None and row["late_at"] is None


async def test_a_proposed_notice_is_never_caught_up_again(feed_db: Pool) -> None:  # noqa: F811
    idx = await missed(feed_db)
    async with feed_db.connection() as conn:
        await conn.execute(
            "INSERT INTO trading.agent_runs (run_id, disclosure_index, ticker, company_name, event_type, kind, status,"
            " outcome, mode, run_set, visible, strategy_version, is_fixture, started_at, explain)"
            " VALUES (%s, %s, 'TSTAA', 'T', 'E2', 'propose', 'interrupted', 'PROPOSE', 'paper', 'live', true, 'v',"
            " false, now(), '{}'::jsonb)",
            (f"run-live-{idx}", idx),
        )
        await conn.commit()
        assert idx not in await catch_up(conn, MON_1251)


@pytest.mark.parametrize(
    ("strategy", "risk_detail", "expected"),
    [
        ("PROPOSE", "KAP gecikmesi 300 saniyeyi aştı: HOLD.", True),
        ("PROPOSE", "LLM kotası bitti: HOLD.", False),
        ("NO_TRADE", "KAP gecikmesi 300 saniyeyi aştı: HOLD.", False),
    ],
)
async def test_only_a_strategy_pass_blocked_by_late_arrival_is_caught_up(
    feed_db: Pool,  # noqa: F811
    strategy: str,
    risk_detail: str,
    expected: bool,
) -> None:
    idx = await missed(feed_db, status="done", reason="NO_TRADE")
    run_id = f"run-live-{idx}"
    explain = {
        "rule_decision": {"outcome": strategy},
        "risk_checks": [{"rule_code": "R11", "outcome": "hold", "detail_tr": risk_detail}],
    }
    async with feed_db.connection() as conn:
        await conn.execute(
            "INSERT INTO trading.agent_runs (run_id,disclosure_index,ticker,company_name,event_type,kind,status,"
            "outcome,mode,run_set,strategy_version,started_at,explain) VALUES "
            "(%s,%s,'TSTAA','T','E2','no_trade','completed','NO_TRADE','personal','live','v',%s,%s)",
            (run_id, idx, MON_1251, Jsonb(explain)),
        )
        await conn.execute("UPDATE ops.agent_feed SET run_id=%s WHERE disclosure_index=%s", (run_id, idx))
        await conn.commit()
        assert (idx in await catch_up(conn, MON_1251)) is expected
        assert await catch_up(conn, MON_1251) == ()


async def test_a_caught_row_runs_past_its_window_and_says_it_is_late(
    feed_db: Pool,  # noqa: F811
    redis: aioredis.Redis,  # noqa: F811
) -> None:
    idx = await missed(feed_db)
    runner = FakeRunner()
    feed = feed_at(feed_db, redis, MON_1251, runner)
    await feed.ensure_group()

    assert idx in await feed.catch_up()
    swept = await feed.sweep()
    assert idx in swept.redriven
    async with feed_db.connection() as conn:
        late = await late_of(conn, idx)
    assert late is not None and late.label_tr() == "Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)"

    handled = await feed.read_new()
    assert [(h.index, h.status) for h in handled if h.index == idx] == [(idx, "done")]
    assert runner.calls == [idx]
    assert await feed.catch_up() == ()  # done: nothing new, no second card or message


async def test_on_time_rows_have_no_late_mode(feed_db: Pool) -> None:  # noqa: F811
    idx = await add_disclosure(feed_db, route="E2")
    async with feed_db.connection() as conn:
        assert await late_of(conn, idx) is None


async def test_a_late_row_ends_once_the_lookback_passed(
    feed_db: Pool,  # noqa: F811
    redis: aioredis.Redis,  # noqa: F811
) -> None:
    idx = await missed(feed_db)
    async with feed_db.connection() as conn:
        await catch_up(conn, MON_1251)
    runner = FakeRunner()
    handled = await feed_at(feed_db, redis, WED_1200, runner).handle(idx)
    assert (handled.status, handled.reason) == ("expired_unrun", LATE_LOOKBACK_GONE) and runner.calls == []
    async with feed_db.connection() as conn:
        assert await catch_up(conn, WED_1200) == ()  # late_at stays set: never caught a second time
