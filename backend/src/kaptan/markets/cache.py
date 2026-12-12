"""A small in-memory cache with an age limit per read and one load per key at a time.

Used for charts, sparklines, search answers and single quotes. A caller waits at most `wait_s` for a load; a load
that takes longer keeps running and fills the cache for the next caller. A failed load keeps the older value.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable, Hashable
from datetime import datetime
from functools import partial
from typing import Final, Generic, TypeVar

from kaptan.markets.net import ProviderError

log = logging.getLogger("kaptan.markets")

T = TypeVar("T")
DEFAULT_MAX_ITEMS: Final = 2000


class TtlCache(Generic[T]):
    def __init__(self, *, now: Callable[[], datetime], max_items: int = DEFAULT_MAX_ITEMS) -> None:
        self._now = now
        self._max = max_items
        self._values: dict[Hashable, tuple[datetime, T]] = {}
        self._inflight: dict[Hashable, asyncio.Task[T | None]] = {}

    def peek(self, key: Hashable, max_age_s: float) -> T | None:
        """The value when it is younger than `max_age_s`, else None."""
        found = self._values.get(key)
        if found is None or (self._now() - found[0]).total_seconds() >= max_age_s:
            return None
        return found[1]

    def last(self, key: Hashable) -> T | None:
        """The value at any age (None when never loaded)."""
        found = self._values.get(key)
        return None if found is None else found[1]

    def put(self, key: Hashable, value: T) -> None:
        self._values[key] = (self._now(), value)
        if len(self._values) > self._max:
            oldest = sorted(self._values, key=lambda k: self._values[k][0])[: max(1, self._max // 10)]
            for k in oldest:
                self._values.pop(k, None)

    async def _load(self, key: Hashable, load: Callable[[], Awaitable[T]]) -> T | None:
        try:
            value = await load()
        except asyncio.CancelledError:
            raise
        except ProviderError as exc:
            log.warning("markets cache %s: %s", key, exc)
            return self.last(key)
        except Exception as exc:  # a provider answer we did not foresee: keep the older value, say what failed
            log.warning("markets cache %s: %s", key, type(exc).__name__)
            return self.last(key)
        self.put(key, value)
        return value

    def start(self, key: Hashable, load: Callable[[], Awaitable[T]]) -> asyncio.Task[T | None]:
        """The running load of `key`, or a new one (never two at once)."""
        task = self._inflight.get(key)
        if task is None or task.done():
            task = asyncio.get_running_loop().create_task(self._load(key, load))
            self._inflight[key] = task
            task.add_done_callback(partial(self._forget, key))
        return task

    def _forget(self, key: Hashable, task: asyncio.Task[T | None]) -> None:
        if self._inflight.get(key) is task:
            del self._inflight[key]

    async def get(
        self, key: Hashable, max_age_s: float, load: Callable[[], Awaitable[T]], *, wait_s: float
    ) -> T | None:
        """A fresh value, else the load's result within `wait_s`, else the older value (or None)."""
        fresh = self.peek(key, max_age_s)
        if fresh is not None:
            return fresh
        try:
            return await asyncio.wait_for(asyncio.shield(self.start(key, load)), wait_s)
        except TimeoutError:
            return self.last(key)

    async def aclose(self) -> None:
        tasks = list(self._inflight.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
