"""Migration 0045: a live limit version still at the old 2× edge/cost floor moves to 1.5×, audited (2026-12-12)."""

from __future__ import annotations

import argparse
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest

from kaptan import bootstrap
from kaptan.audit.verify import verify_db
from kaptan.db import DictConn, connect
from kaptan.risk.active_limits import active_limits
from kaptan.settings import Settings
from tests.conftest import BACKEND
from tests.integration import scratch_db

pytestmark = pytest.mark.integration

DB = "kaptan_test_p_m0045"
BEFORE = "0044_opinions"


def _alembic(url: str, action: str, rev: str) -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.cmd_opts = argparse.Namespace(x=[f"url={url}"])
    getattr(command, action)(cfg, rev)


@pytest.fixture
def db_url(migrated: Settings) -> Iterator[str]:
    owner = migrated.database_owner_url
    assert owner is not None
    url = scratch_db.recreate(owner.get_secret_value(), DB)
    _alembic(url, "upgrade", BEFORE)
    yield url
    scratch_db.drop(owner.get_secret_value(), DB)


async def _seed(url: str, settings: Settings, ratio: float) -> None:
    """The bootstrap's v1, then the edge/cost value an older install was seeded with."""
    conn = await connect(url)
    try:
        await bootstrap.bootstrap_data(conn, settings)
        await conn.execute(
            "UPDATE trading.limits SET value = %s WHERE version = 1 AND key = 'min_edge_cost_ratio'", (ratio,)
        )
        await conn.commit()
    finally:
        await conn.close()


async def _rows(conn: DictConn, query: str) -> list[dict[str, object]]:
    async with conn.cursor() as cur:
        await cur.execute(query)
        return [dict(r) for r in await cur.fetchall()]


async def test_the_old_2x_floor_becomes_an_audited_1_5x_version(db_url: str, migrated: Settings) -> None:
    await _seed(db_url, migrated, 2.0)
    _alembic(db_url, "upgrade", "head")
    conn = await connect(db_url)
    try:
        active = await active_limits(conn)
        assert active.version == 2
        assert str(active.limits.min_edge_cost_ratio) == "1.5"
        v1 = await active_limits_at(conn, 1)
        v2 = await active_limits_at(conn, 2)
        assert {k: v for k, v in v1.items() if k != "min_edge_cost_ratio"} == {
            k: v for k, v in v2.items() if k != "min_edge_cost_ratio"
        }
        statuses = await _rows(conn, "SELECT version, status, reason FROM trading.limit_versions ORDER BY version")
        assert [(r["version"], r["status"]) for r in statuses] == [(1, "superseded"), (2, "active")]
        assert statuses[1]["reason"] == "kullanıcı kararı 2026-12-12"
        audit = await _rows(conn, "SELECT action, entity_id, payload FROM audit.audit_log ORDER BY chain_pos")
        tail = audit[-3:]
        assert [a["action"] for a in tail] == ["limits.proposed", "auth.single_user_waiver", "limits.approved"]
        assert all(a["entity_id"] == "2" for a in tail)
        assert tail[0]["payload"] == {
            "key": "min_edge_cost_ratio",
            "from": 2,
            "to": 1.5,
            "role": "risk_officer",
            "reason": "kullanıcı kararı 2026-12-12",
        }
        report = await verify_db(conn, datetime.now(UTC).isoformat())
        assert report["ok"] is True, report
    finally:
        await conn.close()
    # down is a no-op (append-only ledger); up again finds 1.5 and writes nothing new
    _alembic(db_url, "downgrade", BEFORE)
    _alembic(db_url, "upgrade", "head")
    conn = await connect(db_url)
    try:
        assert len(await _rows(conn, "SELECT version FROM trading.limit_versions")) == 2
        assert len(await _rows(conn, "SELECT seq FROM audit.audit_log")) == len(audit)
    finally:
        await conn.close()


async def test_a_floor_the_owner_chose_is_left_alone(db_url: str, migrated: Settings) -> None:
    await _seed(db_url, migrated, 1.8)
    _alembic(db_url, "upgrade", "head")
    conn = await connect(db_url)
    try:
        active = await active_limits(conn)
        assert active.version == 1
        assert str(active.limits.min_edge_cost_ratio) == "1.8"
        assert not await _rows(conn, "SELECT seq FROM audit.audit_log WHERE action LIKE 'limits.%'")
    finally:
        await conn.close()


async def test_a_fresh_install_starts_at_1_5x(db_url: str, migrated: Settings) -> None:
    _alembic(db_url, "upgrade", "head")  # no limit version yet: nothing to change
    conn = await connect(db_url)
    try:
        await bootstrap.bootstrap_data(conn, migrated)
        active = await active_limits(conn)
        assert active.version == 1
        assert str(active.limits.min_edge_cost_ratio) == "1.5"
    finally:
        await conn.close()


async def active_limits_at(conn: DictConn, version: int) -> dict[str, float]:
    rows = await _rows(conn, f"SELECT key, value FROM trading.limits WHERE version = {version}")  # noqa: S608
    return {str(r["key"]): float(str(r["value"])) for r in rows}
