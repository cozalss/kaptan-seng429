"""R06 edge/cost floor 2× → 1.5× on the live limit version (kullanıcı kararı 2026-12-12).

Revision ID: 0045_edge_cost_floor
Revises: 0044_opinions
Create Date: 2026-12-12

PR #2 lowered the canonical `min_edge_cost_ratio` to 1.5 (`LIMITS_V1`, so a fresh install seeds 1.5), but a
database set up earlier keeps its active limit version at 2 and the risk gate reads that version. The owner
decided in writing on 2026-12-12 that 1.5 applies without a panel approval. This writes it the way the panel's
limit flow does (kaptan.risk.limits `propose` + `decide`): a new version = the active values with the one key
changed, the old active one superseded, and the audit records `limits.proposed`, `auth.single_user_waiver`
and `limits.approved` appended to the hash chain (kaptan.audit.writer `chain_entries`).

Only an active value of exactly 2 (the old default) is changed; any other value was the owner's own choice and
stays. No active version (a fresh database before `kaptan.bootstrap`): nothing to do.

Downgrade changes nothing: the audit ledger is append-only, so a way back is a new limit version through the
panel, like any other change.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Final

from alembic import op

revision = "0045_edge_cost_floor"
down_revision = "0044_opinions"
branch_labels = None
depends_on = None

KEY: Final = "min_edge_cost_ratio"
OLD: Final = 2.0
NEW: Final = 1.5
REASON: Final = "kullanıcı kararı 2026-12-12"
ACTOR: Final = "system:migration_0045"


def _active(cur: Any) -> tuple[int, list[tuple[str, float, int]]] | None:
    cur.execute("SELECT version FROM trading.limit_versions WHERE status = 'active' FOR UPDATE")
    row = cur.fetchone()
    if row is None:
        return None
    version = int(row[0])
    cur.execute("SELECT key, value, ord FROM trading.limits WHERE version = %s ORDER BY ord", (version,))
    return version, [(str(k), float(v), int(o)) for k, v, o in cur.fetchall()]


def _audit(cur: Any, version: int, now: datetime) -> None:
    from kaptan.audit.writer import AUDIT_LOCK_KEY, INSERT_SQL, AuditDraft, chain_entries, insert_params
    from kaptan.auth.four_eyes import WAIVER_ACTION
    from kaptan.domain.roles import OWNER

    entity = str(version)
    waiver = {
        "waiver": "single_user_waiver",
        "flow": "limits",
        "entity_type": "limit_version",
        "entity_id": entity,
        "first_uid": OWNER.uid,
    }
    change = {"key": KEY, "from": 2, "to": NEW, "role": OWNER.role, "reason": REASON}
    drafts = [
        AuditDraft(ACTOR, "limits.proposed", "limit_version", entity, change, occurred_at=now),
        AuditDraft(ACTOR, WAIVER_ACTION, "limit_version", entity, waiver, occurred_at=now),
        AuditDraft(
            ACTOR,
            "limits.approved",
            "limit_version",
            entity,
            {"proposed_by": OWNER.uid, "role": OWNER.role, "reason": REASON},
            occurred_at=now,
        ),
    ]
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (AUDIT_LOCK_KEY,))
    cur.execute("SELECT chain_pos, hash FROM audit.audit_log ORDER BY chain_pos DESC LIMIT 1")
    last = cur.fetchone()
    last_pos, last_hash = (0, None) if last is None else (int(last[0]), str(last[1]))
    entries = chain_entries(drafts, last_pos=last_pos, last_hash=last_hash, now=now)
    cur.executemany(INSERT_SQL, [insert_params(e) for e in entries])


def upgrade() -> None:
    from psycopg.types.json import Jsonb

    from kaptan.domain.roles import OWNER
    from kaptan.domain.schemas._base import iso_ms

    conn = op.get_bind().connection.driver_connection
    with conn.cursor() as cur:
        active = _active(cur)
        if active is None:
            return
        old_version, values = active
        if not any(k == KEY and v == OLD for k, v, _ in values):
            return
        wall = datetime.now(UTC)
        now = wall.replace(microsecond=(wall.microsecond // 1000) * 1000)  # the ledger keeps milliseconds
        sig = {"uid": OWNER.uid, "name": OWNER.name, "role": OWNER.role, "at": iso_ms(now), "reason": REASON}
        cur.execute("SELECT max(version) FROM trading.limit_versions")
        version = int(cur.fetchone()[0]) + 1
        # migration 0021: the two-person CHECK admits the audited single-user waiver only
        cur.execute("SET LOCAL kaptan.single_user_waiver = 'on'")
        cur.execute("UPDATE trading.limit_versions SET status = 'superseded' WHERE version = %s", (old_version,))
        cur.execute(
            "INSERT INTO trading.limit_versions (version, status, reason, created_at, effective_from, proposed_by, "
            "decided_by) VALUES (%s, 'active', %s, %s, %s, %s, %s)",
            (version, REASON, now, now, Jsonb(sig), Jsonb(sig)),
        )
        cur.executemany(
            "INSERT INTO trading.limits (version, key, value, ord) VALUES (%s, %s, %s, %s)",
            [(version, k, NEW if k == KEY else v, o) for k, v, o in values],
        )
        _audit(cur, version, now)


def downgrade() -> None:
    """Nothing: the ledger is append-only; going back is a new limit version through the panel."""
