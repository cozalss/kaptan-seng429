"""Kurumlar ne diyor?: brokerage houses' published opinions and consensus snapshots (kaptan.opinions).

Revision ID: 0044_opinions
Revises: 0043_market_watch
Create Date: 2026-12-12

Two new tables, additive and reversible. `core.analyst_opinion` is append-only: one row per content hash (who said
what about which share on which day); a later fetch of the same row only moves `last_seen_at`. A row with a
`dq_flag` failed a data-quality check: kept for the record, never shown. `core.analyst_consensus`: one row per
source, share and day. Fields and links only: no person's name, no report text.
"""

from __future__ import annotations

from alembic import op

revision = "0044_opinions"
down_revision = "0043_market_watch"
branch_labels = None
depends_on = None

UP = """
CREATE TABLE core.analyst_opinion (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  segment          text NOT NULL CHECK (segment IN ('bist', 'abd')),
  code             text NOT NULL CHECK (code ~ '^[A-Z0-9-]{1,10}$'),
  source           text NOT NULL CHECK (source IN ('isyatirim', 'hedeffiyat', 'yahoo')),
  institution      text NOT NULL CHECK (length(institution) BETWEEN 1 AND 120),
  rating_raw       text NOT NULL CHECK (length(rating_raw) BETWEEN 1 AND 60),
  rating           text NOT NULL CHECK (rating IN ('olumlu', 'notr', 'olumsuz', 'gorus_yok')),
  target           numeric(18,4) CHECK (target IS NULL OR target > 0),
  currency         text NOT NULL CHECK (currency IN ('TRY', 'USD')),
  opinion_date     date NOT NULL,
  prior_rating_raw text CHECK (prior_rating_raw IS NULL OR length(prior_rating_raw) <= 60),
  prior_target     numeric(18,4) CHECK (prior_target IS NULL OR prior_target > 0),
  change           text CHECK (change IN ('up', 'down', 'init', 'same')),
  price_on_date    numeric(18,4) CHECK (price_on_date IS NULL OR price_on_date > 0),
  url              text NOT NULL CHECK (url ~ '^https://'),
  dq_flag          text,
  content_hash     text NOT NULL UNIQUE CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  fetched_at       timestamptz NOT NULL,
  last_seen_at     timestamptz NOT NULL
);
CREATE INDEX analyst_opinion_feed_idx ON core.analyst_opinion (segment, opinion_date DESC, id DESC);
CREATE INDEX analyst_opinion_code_idx ON core.analyst_opinion (segment, code, opinion_date DESC);

CREATE TABLE core.analyst_consensus (
  segment        text NOT NULL CHECK (segment IN ('bist', 'abd')),
  code           text NOT NULL CHECK (code ~ '^[A-Z0-9-]{1,10}$'),
  source         text NOT NULL CHECK (source IN ('yahoo', 'hedeffiyat')),
  as_of          date NOT NULL,
  n_opinions     integer NOT NULL CHECK (n_opinions >= 0),
  positive       integer NOT NULL CHECK (positive >= 0),
  neutral        integer NOT NULL CHECK (neutral >= 0),
  negative       integer NOT NULL CHECK (negative >= 0),
  target_low     numeric(18,4) CHECK (target_low IS NULL OR target_low > 0),
  target_mean    numeric(18,4) CHECK (target_mean IS NULL OR target_mean > 0),
  target_median  numeric(18,4) CHECK (target_median IS NULL OR target_median > 0),
  target_high    numeric(18,4) CHECK (target_high IS NULL OR target_high > 0),
  currency       text NOT NULL CHECK (currency IN ('TRY', 'USD')),
  price_at_fetch numeric(18,4) CHECK (price_at_fetch IS NULL OR price_at_fetch > 0),
  url            text NOT NULL CHECK (url ~ '^https://'),
  fetched_at     timestamptz NOT NULL,
  PRIMARY KEY (segment, code, source, as_of)
);
GRANT SELECT, INSERT, UPDATE ON core.analyst_opinion, core.analyst_consensus TO kaptan_app;
GRANT USAGE, SELECT ON SEQUENCE core.analyst_opinion_id_seq TO kaptan_app;
"""

DOWN = """
DROP TABLE IF EXISTS core.analyst_consensus;
DROP TABLE IF EXISTS core.analyst_opinion;
"""


def upgrade() -> None:
    op.get_bind().exec_driver_sql(UP)


def downgrade() -> None:
    op.get_bind().exec_driver_sql(DOWN)
