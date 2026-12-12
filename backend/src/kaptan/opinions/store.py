"""Writing opinions and consensus snapshots, and the few reads the jobs need (which shares, what is already known).

Opinions are append-only by content hash: a row seen again only moves `last_seen_at`. A new row whose source showed
no previous opinion gets the previous one we stored ourselves for the same house and share (`fill_priors`), so a
reiteration reads "korudu" and a change has its direction even when the source shows only today's state.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from kaptan.opinions.models import ConsensusRow, OpinionRow, Segment, Source
from kaptan.opinions.normalise import with_prior
from kaptan.reference._sql import Conn, execute_many, fetch_all

INSERT_OPINION_SQL: Final = """
INSERT INTO core.analyst_opinion (segment, code, source, institution, rating_raw, rating, target, currency,
  opinion_date, prior_rating_raw, prior_target, change, price_on_date, url, dq_flag, content_hash, fetched_at,
  last_seen_at)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT (content_hash) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at
"""
KNOWN_SQL: Final = "SELECT content_hash FROM core.analyst_opinion WHERE content_hash = ANY(%s)"
LATEST_SQL: Final = """
SELECT DISTINCT ON (institution, code) institution, code, opinion_date, rating_raw, target
  FROM core.analyst_opinion
 WHERE segment = %s AND source = %s AND code = ANY(%s) AND dq_flag IS NULL
 ORDER BY institution, code, opinion_date DESC, id DESC
"""
UPSERT_CONSENSUS_SQL: Final = """
INSERT INTO core.analyst_consensus (segment, code, source, as_of, n_opinions, positive, neutral, negative, target_low,
  target_mean, target_median, target_high, currency, price_at_fetch, url, fetched_at)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT (segment, code, source, as_of) DO UPDATE SET n_opinions = EXCLUDED.n_opinions,
  positive = EXCLUDED.positive, neutral = EXCLUDED.neutral, negative = EXCLUDED.negative,
  target_low = EXCLUDED.target_low, target_mean = EXCLUDED.target_mean, target_median = EXCLUDED.target_median,
  target_high = EXCLUDED.target_high, price_at_fetch = EXCLUDED.price_at_fetch, url = EXCLUDED.url,
  fetched_at = EXCLUDED.fetched_at
"""
#: The person's BIST shares: watched (the company watchlist) and held.
MINE_BIST_SQL: Final = """
SELECT ticker AS code FROM core.watchlist
UNION SELECT ticker FROM trading.positions WHERE qty > 0
ORDER BY 1
"""
WATCHED_US_SQL: Final = "SELECT code FROM core.market_watch WHERE segment = 'abd' ORDER BY added_at, code"
COVERED_SQL: Final = """
SELECT DISTINCT code FROM core.analyst_opinion WHERE segment = 'bist' AND source = 'isyatirim' AND last_seen_at >= %s
ORDER BY code
"""
HF_STATE_SQL: Final = """
SELECT code, max(as_of) AS checked FROM core.analyst_consensus WHERE source = 'hedeffiyat' AND code = ANY(%s)
GROUP BY code
"""
HF_URLS_SQL: Final = "SELECT url FROM core.analyst_opinion WHERE source = 'hedeffiyat' AND code = ANY(%s)"


async def codes(conn: Conn, sql: str, params: Sequence[Any] = ()) -> list[str]:
    return [str(r["code"]) for r in await fetch_all(conn, sql, params)]


async def mine_bist(conn: Conn) -> list[str]:
    return await codes(conn, MINE_BIST_SQL)


async def watched_us(conn: Conn) -> list[str]:
    return await codes(conn, WATCHED_US_SQL)


async def covered_bist(conn: Conn, now: datetime) -> list[str]:
    """The shares İş Yatırım listed in the last week."""
    return await codes(conn, COVERED_SQL, (now - timedelta(days=7),))


async def hedeffiyat_state(conn: Conn, wanted: list[str]) -> tuple[dict[str, date], set[str]]:
    """(code → the day its share page was last read, the entry links already stored)."""
    checked = {str(r["code"]): r["checked"] for r in await fetch_all(conn, HF_STATE_SQL, (wanted,))}
    urls = {str(r["url"]) for r in await fetch_all(conn, HF_URLS_SQL, (wanted,))}
    return checked, urls


async def known_hashes(conn: Conn, hashes: Sequence[str]) -> set[str]:
    found = await fetch_all(conn, KNOWN_SQL, (list(hashes),))
    return {str(r["content_hash"]) for r in found}


async def fill_priors(conn: Conn, segment: Segment, source: Source, rows: list[OpinionRow]) -> list[OpinionRow]:
    """New rows without a previous opinion get the house's last stored one (when it is older)."""
    bare = sorted({r.raw.code for r in rows if r.raw.prior_rating_raw is None and r.raw.prior_target is None})
    if not bare:
        return rows
    latest = {
        (str(r["institution"]), str(r["code"])): r for r in await fetch_all(conn, LATEST_SQL, (segment, source, bare))
    }
    out = []
    for row in rows:
        prev = latest.get((row.raw.institution, row.raw.code))
        bare_row = row.raw.prior_rating_raw is None and row.raw.prior_target is None
        if prev is not None and bare_row and prev["opinion_date"] < row.raw.opinion_date:
            target: Decimal | None = prev["target"]
            row = with_prior(row, str(prev["rating_raw"]), target)
        out.append(row)
    return out


def _opinion_params(row: OpinionRow, now: datetime) -> tuple[Any, ...]:
    r = row.raw
    return (
        r.segment, r.code, r.source, r.institution, r.rating_raw, row.rating, r.target, r.currency, r.opinion_date,
        r.prior_rating_raw, r.prior_target, row.change, r.price_on_date, r.url, row.dq_flag, row.content_hash, now, now,
    )  # fmt: skip


async def save_opinions(conn: Conn, rows: Sequence[OpinionRow], now: datetime) -> int:
    """Insert new rows, touch known ones; returns how many were new."""
    if not rows:
        return 0
    unique = list({r.content_hash: r for r in rows}.values())
    known = await known_hashes(conn, [r.content_hash for r in unique])
    await execute_many(conn, INSERT_OPINION_SQL, [_opinion_params(r, now) for r in unique])
    return len(unique) - len(known)


def _consensus_params(c: ConsensusRow, now: datetime) -> tuple[Any, ...]:
    return (
        c.segment, c.code, c.source, c.as_of, c.n_opinions, c.positive, c.neutral, c.negative, c.target_low,
        c.target_mean, c.target_median, c.target_high, c.currency, c.price_at_fetch, c.url, now,
    )  # fmt: skip


async def save_consensus(conn: Conn, rows: Sequence[ConsensusRow], now: datetime) -> int:
    return await execute_many(conn, UPSERT_CONSENSUS_SQL, [_consensus_params(c, now) for c in rows])
