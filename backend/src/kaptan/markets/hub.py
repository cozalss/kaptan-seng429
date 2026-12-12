"""The market hub: one in-memory snapshot per feed, kept fresh only while someone is looking.

    snapshot, stale = await hub.read("bist")

A read marks interest in the feed and starts its poller if none runs. When the snapshot is missing or older than
the feed's age limit (by market state: e.g. BIST 30 s open, 15 min closed), one shared refresh starts (single
flight: concurrent readers wait on the same one) and the reader waits for it at most `wait_s` (4 s). A refresh that
fails keeps the older quotes and marks the snapshot failed; a reader then gets `stale=True`, as it does when the
refresh is still running after the wait.

A refresh whose answer leaves out a symbol it answered before (and that the feed still expects) keeps that older
quote with its own `seen` time but marks the snapshot `partial`, so readers get `stale=True`: old prices are never
re-stamped as fresh. A left-out quote is dropped once older than max(3 × the age limit, 30 min); the floor lets the
budgeted spark rotation (~11 min a cycle) keep its rows.

Pollers sleep the feed's age limit between refreshes and stop after `idle_s` (3 min) without a read, so an idle
panel makes no outbound call. `aclose()` cancels everything.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable, Collection, Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from types import MappingProxyType
from typing import Final

from kaptan.markets.models import Quote
from kaptan.markets.net import ProviderError

log = logging.getLogger("kaptan.markets")

IDLE_S: Final = 180.0
WAIT_S: Final = 4.0
#: A quote a refresh left out is kept (as stale) for max(CARRY_FACTOR × the feed's age limit, CARRY_MIN_S).
CARRY_FACTOR: Final = 3.0
CARRY_MIN_S: Final = 30 * 60.0

Sleep = Callable[[float], Awaitable[None]]
Fetch = Callable[[], Awaitable[Mapping[str, Quote]]]


@dataclass(frozen=True, slots=True)
class Snapshot:
    """Quotes by provider symbol; `seen` = when each last came back; `fetched_at` = last refresh that brought
    something, `checked_at` = last attempt; `partial` = the last answer left out quotes that are still served."""

    quotes: Mapping[str, Quote] = field(default_factory=lambda: MappingProxyType({}))
    fetched_at: datetime | None = None
    checked_at: datetime | None = None
    failed: bool = False
    seen: Mapping[str, datetime] = field(default_factory=lambda: MappingProxyType({}))
    partial: bool = False


@dataclass(frozen=True, slots=True)
class FeedSpec:
    fetch: Fetch
    max_age_s: Callable[[datetime], float]
    #: The symbols the feed asks for now (None: every symbol it ever answered); others are dropped at once.
    expected: Callable[[], Collection[str]] | None = None


EMPTY: Final = Snapshot()


class MarketHub:
    def __init__(
        self,
        specs: Mapping[str, FeedSpec],
        *,
        now: Callable[[], datetime],
        sleep: Sleep = asyncio.sleep,
        idle_s: float = IDLE_S,
        wait_s: float = WAIT_S,
    ) -> None:
        self._specs = dict(specs)
        self._now = now
        self._sleep = sleep
        self._idle_s = idle_s
        self._wait_s = wait_s
        self._snaps: dict[str, Snapshot] = {}
        self._touched: dict[str, datetime] = {}
        self._pollers: dict[str, asyncio.Task[None]] = {}
        self._inflight: dict[str, asyncio.Task[Snapshot]] = {}

    def snapshot(self, feed: str) -> Snapshot:
        return self._snaps.get(feed, EMPTY)

    @property
    def polling(self) -> frozenset[str]:
        """Feeds with a running poller."""
        return frozenset(f for f, t in self._pollers.items() if not t.done())

    def expire(self, feed: str) -> None:
        """The next read refreshes `feed` (its symbol list changed); the quotes stay until then."""
        snap = self.snapshot(feed)
        if snap.checked_at is not None:
            self._snaps[feed] = replace(snap, checked_at=None)

    def _max_age(self, feed: str) -> float:
        return self._specs[feed].max_age_s(self._now())

    def _expired(self, feed: str) -> bool:
        checked = self.snapshot(feed).checked_at
        return checked is None or (self._now() - checked).total_seconds() >= self._max_age(feed)

    async def read(self, feed: str) -> tuple[Snapshot, bool]:
        """The feed's snapshot and whether it is stale (last refresh failed, or still running after the wait)."""
        if feed not in self._specs:
            raise KeyError(feed)
        self._touched[feed] = self._now()
        self._ensure_poller(feed)
        timed_out = False
        if self._expired(feed):
            try:
                await asyncio.wait_for(asyncio.shield(self._start_refresh(feed)), self._wait_s)
            except TimeoutError:
                timed_out = True
        snap = self.snapshot(feed)
        return snap, snap.failed or snap.partial or timed_out

    def _start_refresh(self, feed: str) -> asyncio.Task[Snapshot]:
        task = self._inflight.get(feed)
        if task is None or task.done():
            task = asyncio.get_running_loop().create_task(self._refresh(feed))
            self._inflight[feed] = task
        return task

    async def _refresh(self, feed: str) -> Snapshot:
        old = self.snapshot(feed)
        try:
            fresh = await self._specs[feed].fetch()
        except asyncio.CancelledError:
            raise
        except ProviderError as exc:
            log.warning("markets %s refresh failed: %s", feed, exc)
            snap = replace(old, checked_at=self._now(), failed=True)
        except Exception as exc:  # an answer we did not foresee: keep the older quotes, never crash a poller
            log.warning("markets %s refresh failed: %s", feed, type(exc).__name__)
            snap = replace(old, checked_at=self._now(), failed=True)
        else:
            snap = self._merged(feed, old, fresh)
        self._snaps[feed] = snap
        return snap

    def _merged(self, feed: str, old: Snapshot, fresh: Mapping[str, Quote]) -> Snapshot:
        """The fresh answer plus the older quotes it left out (still expected and young enough), never re-stamped."""
        done = self._now()
        spec = self._specs[feed]
        expected = None if spec.expected is None else spec.expected()
        oldest = done - timedelta(seconds=max(CARRY_FACTOR * self._max_age(feed), CARRY_MIN_S))
        carried = {
            s: t
            for s, t in old.seen.items()
            if s not in fresh and s in old.quotes and t >= oldest and (expected is None or s in expected)
        }
        quotes = {**{s: old.quotes[s] for s in carried}, **fresh}
        seen = {**carried, **dict.fromkeys(fresh, done)}
        fetched = done if fresh else old.fetched_at
        return Snapshot(MappingProxyType(quotes), fetched, done, False, MappingProxyType(seen), bool(carried))

    def _ensure_poller(self, feed: str) -> None:
        task = self._pollers.get(feed)
        if task is None or task.done():
            self._pollers[feed] = asyncio.get_running_loop().create_task(self._poll(feed))

    def _idle(self, feed: str) -> bool:
        touched = self._touched.get(feed)
        return touched is None or (self._now() - touched).total_seconds() > self._idle_s

    async def _poll(self, feed: str) -> None:
        while True:
            await self._sleep(self._max_age(feed))
            if self._idle(feed):
                log.debug("markets %s poller idle, stopping", feed)
                return
            if self._expired(feed):
                await self._start_refresh(feed)

    async def aclose(self) -> None:
        tasks = [*self._pollers.values(), *self._inflight.values()]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._pollers.clear()
        self._inflight.clear()
