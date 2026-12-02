"""Geç yakalama: `ops.agent_feed.late_at`, when catch-up took a missed E1/E2 notice (kaptan.agents.late_catch).

Revision ID: 0042_late_catch
Revises: 0041_learning
Create Date: 2026-12-02

Additive; the person's real database runs this. NULL = an on-time row (every existing row). Set once, never
cleared: a row is caught up at most once (idempotent start-up and sweep).
"""

from __future__ import annotations

from alembic import op

revision = "0042_late_catch"
down_revision = "0041_learning"
branch_labels = None
depends_on = None

UP = """
ALTER TABLE ops.agent_feed ADD COLUMN IF NOT EXISTS late_at timestamptz;
"""

DOWN = """
ALTER TABLE ops.agent_feed DROP COLUMN IF EXISTS late_at;
"""


def upgrade() -> None:
    op.execute(UP)


def downgrade() -> None:
    op.execute(DOWN)
