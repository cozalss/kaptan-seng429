"""What the markets endpoints answer, assembled from the hub's snapshots and the database.

Every answer reads the database first, on a pooled connection it opens itself (`db()`) and gives back BEFORE any
provider is awaited, so slow providers can never hold the pool (max 10). Then the needed feeds are read from the hub
together. No step waits on a provider longer than 4 s: a slow or failed refresh answers the older snapshot with
`stale=true`; a symbol only a provider could confirm answers 503 `provider_unavailable` when it cannot.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from kaptan.db import DictConn
from kaptan.markets import bist, watch
from kaptan.markets.assemble import heatmap_sectors, market_quote, num
from kaptan.markets.bist import Marks, Share
from kaptan.markets.catalog import (
    BIST_INDICES,
    CRYPTO,
    FX,
    OVERVIEW_KEYS,
    US_INDICES,
    US_STOCKS,
    Instrument,
    bist_share,
    find,
    instrument_for,
)
from kaptan.markets.charts import RANGE_SPAN, anchored, chart_max_age, load_chart
from kaptan.markets.hub import Snapshot
from kaptan.markets.lookup import WAIT_S, Found, confirm, local_hits, locate, search
from kaptan.markets.models import EMPTY_SERIES, Quote, SearchHit
from kaptan.markets.runtime import Markets

NO_MARKS: Final = Marks(frozenset(), {}, frozenset())
#: Opens a pooled connection for one database step (commit on success, rollback on error).
Db = Callable[[], AbstractAsyncContextManager[DictConn]]
#: Chart events are read before the line is known, over the range plus this much (a long holiday before the last
#: session), then cut at the line's first point.
EVENT_SLACK: Final = timedelta(days=14)


@dataclass(frozen=True, slots=True)
class View:
    """The database side of one answer."""

    now: datetime
    watch_keys: tuple[tuple[str, str], ...]  # the watch list in its own order
    shares: Mapping[str, Share] = field(default_factory=dict)
    badges: Mapping[str, list[dict[str, str]]] = field(default_factory=dict)
    marks: Marks = NO_MARKS
    watched: frozenset[tuple[str, str]] = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "watched", frozenset(self.watch_keys))

    def doc(self, inst: Instrument, q: Quote | None) -> dict[str, Any]:
        bist_share_ = inst.is_bist_share
        return market_quote(
            inst,
            q,
            now=self.now,
            watched=(inst.segment, inst.code) in self.watched,
            share=self.shares.get(inst.code) if bist_share_ else None,
            badges=self.badges.get(inst.code) if bist_share_ else None,
            marks=self.marks if bist_share_ else None,
        )


async def _view(conn: DictConn, now: datetime, *, shares: bool) -> View:
    watched = tuple(await watch.watched(conn))
    if not shares:
        return View(now, watched)
    listed = await bist.listed_shares(conn, now)
    return View(now, watched, listed, await bist.badges(conn, now), await bist.marks(conn, now))


async def _read(m: Markets, feeds: Iterable[str], shares: Mapping[str, Share]) -> dict[str, tuple[Snapshot, bool]]:
    names = list(dict.fromkeys(feeds))
    if "bist" in names and shares and m.feeds.set_bist_codes(shares):  # no share list read: keep the last one
        m.hub.expire("bist")
    results = await asyncio.gather(*(m.hub.read(f) for f in names))
    return dict(zip(names, results, strict=True))


def _updated_at(reads: Mapping[str, tuple[Snapshot, bool]], now: datetime) -> datetime:
    times = [snap.fetched_at for snap, _ in reads.values() if snap.fetched_at is not None]
    return min(times) if times else now


def _docs(view: View, items: Sequence[Instrument], reads: Mapping[str, tuple[Snapshot, bool]]) -> list[dict[str, Any]]:
    return [view.doc(i, reads[i.feed][0].quotes.get(i.symbol)) for i in items]


async def overview(db: Db, m: Markets, now: datetime) -> dict[str, Any]:
    async with db() as conn:
        view = await _view(conn, now, shares=True)
    items = [entry for key in OVERVIEW_KEYS if (entry := find(*key.split(":"))) is not None]
    reads = await _read(m, (i.feed for i in items), view.shares)
    return {"items": _docs(view, items, reads), "updated_at": _updated_at(reads, now)}


def _segment_items(segment: str, shares: Mapping[str, Share]) -> list[Instrument]:
    if segment == "bist":
        return [*BIST_INDICES, *(bist_share(code, s.name) for code, s in sorted(shares.items()))]
    if segment == "abd":
        return [*US_INDICES, *US_STOCKS]
    return list(CRYPTO if segment == "kripto" else FX)


def _watched_items(view: View, m: Markets) -> list[Instrument]:
    items = []
    for segment, code in view.watch_keys:
        share = view.shares.get(code) if segment == "bist" else None
        inst = instrument_for(segment, code, None if share is None else share.name)
        if inst is not None:
            items.append(inst)
    extra = [i.code for i in items if i.segment == "abd" and find("abd", i.code) is None]
    if m.feeds.add_us(extra):
        m.hub.expire("abd")
    return items


async def market_list(db: Db, m: Markets, segment: str, now: datetime) -> dict[str, Any]:
    async with db() as conn:
        view = await _view(conn, now, shares=segment in ("bist", "izlediklerim"))
    items = _watched_items(view, m) if segment == "izlediklerim" else _segment_items(segment, view.shares)
    reads = await _read(m, (i.feed for i in items), view.shares)
    return {
        "segment": segment,
        "items": _docs(view, items, reads),
        "updated_at": _updated_at(reads, now),
        "stale": any(stale for _, stale in reads.values()),
    }


async def quote(db: Db, m: Markets, segment: str, code: str, now: datetime) -> dict[str, Any] | None:
    async with db() as conn:
        located = await locate(conn, segment, code, now)
        if located is None:
            return None
        view = await _view(conn, now, shares=located.inst.feed == "bist")
    found = await confirm(m, located)
    if found is None:
        return None
    if found.single is not None:
        return view.doc(found.inst, found.single)
    shares = view.shares if found.share is None else {**view.shares, code: found.share}
    reads = await _read(m, [found.inst.feed], shares)
    return view.doc(found.inst, reads[found.inst.feed][0].quotes.get(found.inst.symbol))


async def _events(conn: DictConn, located: Found, range_: str, now: datetime) -> list[dict[str, Any]]:
    """The share's chart events over the range and its slack (cut to the line later); [] for anything else."""
    if not located.inst.is_bist_share:
        return []
    return await bist.chart_events(conn, located.inst.code, now - RANGE_SPAN[range_] - EVENT_SLACK, now)


async def _headline(m: Markets, inst: Instrument) -> Decimal | None:
    reads = await _read(m, [inst.feed], {})
    quote = reads[inst.feed][0].quotes.get(inst.symbol)
    return None if quote is None else quote.price


async def chart(db: Db, m: Markets, segment: str, code: str, range_: str, now: datetime) -> dict[str, Any] | None:
    async with db() as conn:
        located = await locate(conn, segment, code, now)
        if located is None:
            return None
        events = await _events(conn, located, range_, now)
    found = await confirm(m, located)
    if found is None:
        return None
    inst = found.inst

    async def load() -> Any:
        return await load_chart(m.net, inst, range_)

    series = await m.charts.get((inst.chart_symbol, range_), chart_max_age(range_), load, wait_s=WAIT_S)
    series = series or EMPTY_SERIES
    if inst.chart_divisor is not None:  # gold: end the PAXG line on the spot headline
        series = anchored(series, await _headline(m, inst))
    first = series.points[0].t if series.points else now - RANGE_SPAN[range_]
    return {
        "range": range_,
        "currency": inst.currency,
        "prev_close": num(series.prev_close),
        "points": [{"t": p.t, "v": float(p.v)} for p in series.points],
        "events": [e for e in events if e["t"] >= first],
    }


async def sparklines(m: Markets, keys: Sequence[tuple[str, str]]) -> dict[str, Any]:
    items = [inst for segment, code in keys if (inst := instrument_for(segment, code)) is not None]
    series = await m.sparks.get(items, wait_s=WAIT_S)
    return {"series": {f"{s}:{c}": series.get(f"{s}:{c}", []) for s, c in keys}}


async def heatmap(db: Db, m: Markets, now: datetime) -> dict[str, Any]:
    async with db() as conn:
        shares = await bist.listed_shares(conn, now)
    reads = await _read(m, ["bist"], shares)
    snap = reads["bist"][0]
    return {"updated_at": snap.fetched_at or now, "sectors": heatmap_sectors(shares.values(), snap.quotes)}


async def find_symbols(db: Db, m: Markets, q: str) -> list[SearchHit]:
    async with db() as conn:
        local = await local_hits(conn, q)
    return await search(m, q, local)


async def watch_items(conn: DictConn) -> dict[str, Any]:
    return {"items": [{"segment": s, "code": c} for s, c in await watch.watched(conn)]}


async def put_watch(db: Db, m: Markets, segment: str, code: str, *, uid: str, now: datetime) -> dict[str, Any] | None:
    """Star an item; None when nothing knows it (→ 404). A BIST share goes through the company watchlist."""
    if segment != "bist":
        async with db() as conn:
            located = await locate(conn, segment, code, now)
        if located is None or await confirm(m, located) is None:
            return None
    async with db() as conn:
        await watch.add(conn, segment, code, uid=uid, now=now)
        return await watch_items(conn)


async def delete_watch(db: Db, segment: str, code: str, *, uid: str, now: datetime) -> dict[str, Any]:
    async with db() as conn:
        await watch.remove(conn, segment, code, uid=uid, now=now)
        return await watch_items(conn)
