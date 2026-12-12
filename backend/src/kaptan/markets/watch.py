"""The markets watch list ("İzlediklerim") across segments.

A BIST share's star IS the company watchlist (`companies/watch.py`, `core.watchlist`, at most 50, audited
`watchlist.added|removed`), so the company page and the markets page always agree. Everything else (US names,
coins, rates, gold, indices) lives in `core.market_watch` (migration 0043), at most 50 rows, audited
`market_watch.added|removed` in the same transaction.

Every change first takes a transaction-scoped advisory lock (one per table), so two stars at once cannot both see
49 rows and make 51, and a double star is one row and one audit record (`ON CONFLICT DO NOTHING RETURNING`), never
a unique-key 500. A BIST star takes the `core.watchlist` lock around `companies.watch.add_watch` (whose own check
then runs inside it); the company page's own route does not take it yet.
"""

from __future__ import annotations

from datetime import datetime
from typing import Final

from kaptan.api.errors import ApiError
from kaptan.audit.writer import AuditDraft, append, user_actor
from kaptan.companies.watch import add_watch, remove_watch
from kaptan.db import DictConn
from kaptan.reference._sql import execute, fetch_all, fetch_one

MAX_OTHER: Final = 50
ENTITY: Final = "market_watch"

LIST_SQL: Final = """
SELECT 'bist' AS segment, ticker AS code, 0 AS part, ord::bigint AS ord, added_at FROM core.watchlist
UNION ALL
SELECT segment, code, 1, 0, added_at FROM core.market_watch
ORDER BY part, ord, added_at, code
"""
LOCK_SQL: Final = "SELECT pg_advisory_xact_lock(hashtext(%s))"
HAS_SQL: Final = "SELECT 1 AS ok FROM core.market_watch WHERE segment = %s AND code = %s"
COUNT_SQL: Final = "SELECT count(*) AS n FROM core.market_watch"
INSERT_SQL: Final = """
INSERT INTO core.market_watch (segment, code, added_at) VALUES (%s, %s, %s)
ON CONFLICT (segment, code) DO NOTHING RETURNING 1 AS ok
"""
DELETE_SQL: Final = "DELETE FROM core.market_watch WHERE segment = %s AND code = %s RETURNING 1 AS ok"


async def watched(conn: DictConn) -> list[tuple[str, str]]:
    """(segment, code) in list order: the BIST watchlist first (its own order), then the rest by when added."""
    return [(r["segment"], r["code"]) for r in await fetch_all(conn, LIST_SQL)]


async def _audit(conn: DictConn, action: str, segment: str, code: str, uid: str, now: datetime) -> None:
    draft = AuditDraft(
        actor=user_actor(uid),
        action=action,
        entity_type=ENTITY,
        entity_id=f"{segment}:{code}",
        payload={"segment": segment, "code": code},
        occurred_at=now,
    )
    await append(conn, [draft], now=now)


async def _lock(conn: DictConn, table: str) -> None:
    """Serialise changes of `table` until the transaction ends."""
    await execute(conn, LOCK_SQL, (table,))


async def is_watched(conn: DictConn, segment: str, code: str) -> bool:
    if segment == "bist":
        return await fetch_one(conn, "SELECT 1 AS ok FROM core.watchlist WHERE ticker = %s", (code,)) is not None
    return await fetch_one(conn, HAS_SQL, (segment, code)) is not None


async def add(conn: DictConn, segment: str, code: str, *, uid: str, now: datetime) -> None:
    """Star an item (already starred: nothing changes). 409 `watchlist_full` at 50; BIST 404s an unknown code."""
    async with conn.transaction():
        if segment == "bist":
            await _lock(conn, "core.watchlist")
            await add_watch(conn, code, uid=uid, now=now)
            return
        await _lock(conn, "core.market_watch")
        if await fetch_one(conn, HAS_SQL, (segment, code)) is not None:
            return
        count = await fetch_one(conn, COUNT_SQL)
        if count is not None and int(count["n"]) >= MAX_OTHER:
            raise ApiError(409, "watchlist_full", f"İzleme listen dolu ({MAX_OTHER}). Birini çıkar, sonra ekle.")
        if await fetch_one(conn, INSERT_SQL, (segment, code, now)) is not None:
            await _audit(conn, "market_watch.added", segment, code, uid, now)


async def remove(conn: DictConn, segment: str, code: str, *, uid: str, now: datetime) -> None:
    """Un-star an item (not on the list: nothing changes)."""
    async with conn.transaction():
        if segment == "bist":
            await _lock(conn, "core.watchlist")
            await remove_watch(conn, code, uid=uid, now=now)
            return
        await _lock(conn, "core.market_watch")
        if await fetch_one(conn, DELETE_SQL, (segment, code)) is not None:
            await _audit(conn, "market_watch.removed", segment, code, uid, now)
