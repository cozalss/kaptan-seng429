"""Piyasalar: the watch list of everything that is not a BIST share (kaptan.markets.watch).

Revision ID: 0043_market_watch
Revises: 0042_late_catch
Create Date: 2026-12-12

One new table, additive (the person's real database runs this). A BIST share's star stays in `core.watchlist`
(the company page's list); US names, coins, rates, gold and indices go to `core.market_watch`, one row per
(segment, code), at most 50 (checked by the app, like the watchlist).
"""

from __future__ import annotations

from alembic import op

revision = "0043_market_watch"
down_revision = "0042_late_catch"
branch_labels = None
depends_on = None

UP = """
CREATE TABLE core.market_watch (
  segment  text NOT NULL CHECK (segment IN ('abd', 'kripto', 'doviz', 'endeks')),
  code     text NOT NULL CHECK (code ~ '^[A-Z0-9-]{1,10}$'),
  added_at timestamptz NOT NULL,
  PRIMARY KEY (segment, code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON core.market_watch TO kaptan_app;
"""

DOWN = """
DROP TABLE IF EXISTS core.market_watch;
"""


def upgrade() -> None:
    op.get_bind().exec_driver_sql(UP)


def downgrade() -> None:
    op.get_bind().exec_driver_sql(DOWN)
