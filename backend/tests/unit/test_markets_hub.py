"""The market hub and the TTL cache: single flight, stale on failure or slowness, idle pollers stop."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from kaptan.markets.cache import TtlCache
from kaptan.markets.hub import FeedSpec, MarketHub
from kaptan.markets.models import Quote
from kaptan.markets.net import ProviderError


class FakeTime:
    def __init__(self) -> None:
        self.at = datetime(2026, 12, 12, 9, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self.at

    def advance(self, seconds: float) -> None:
        self.at += timedelta(seconds=seconds)

    async def sleep(self, seconds: float) -> None:
        self.advance(seconds)
        await asyncio.sleep(0)


class Source:
    """A feed fetch that counts calls; `error` makes the next calls fail, `gate` holds them until set."""

    def __init__(self) -> None:
        self.calls = 0
        self.error: Exception | None = None
        self.gate: asyncio.Event | None = None

    async def __call__(self) -> Mapping[str, Quote]:
        self.calls += 1
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return {"A": Quote("A", Decimal(self.calls)), f"S{self.calls}": Quote(f"S{self.calls}", Decimal(1))}


def make_hub(
    source: Source, time: FakeTime, *, max_age: float = 30.0, wait_s: float = 4.0, fake_sleep: bool = False
) -> MarketHub:
    """`fake_sleep`: the poller's sleep moves the fake clock (else it really sleeps, i.e. stays out of the way)."""
    spec = FeedSpec(source, lambda _now: max_age)
    sleep = time.sleep if fake_sleep else asyncio.sleep
    return MarketHub({"f": spec}, now=time.now, sleep=sleep, idle_s=180.0, wait_s=wait_s)


async def spin(n: int = 200) -> None:
    for _ in range(n):
        await asyncio.sleep(0)


async def test_first_read_fetches_and_is_fresh() -> None:
    time, source = FakeTime(), Source()
    hub = make_hub(source, time)
    snap, stale = await hub.read("f")
    assert not stale
    assert snap.quotes["A"].price == Decimal(1)
    assert snap.fetched_at == time.at
    await hub.aclose()


async def test_reads_inside_the_age_limit_do_not_refetch() -> None:
    time, source = FakeTime(), Source()
    hub = make_hub(source, time)
    await hub.read("f")
    time.advance(10)
    await hub.read("f")
    assert source.calls == 1
    time.advance(25)
    snap, _ = await hub.read("f")
    assert source.calls == 2
    assert set(snap.quotes) == {"A", "S1", "S2"}  # merged: a symbol missing from one answer keeps its quote
    assert snap.quotes["A"].price == Decimal(2)
    await hub.aclose()


async def test_concurrent_reads_share_one_refresh() -> None:
    time, source = FakeTime(), Source()
    source.gate = asyncio.Event()
    hub = make_hub(source, time)
    readers = [asyncio.create_task(hub.read("f")) for _ in range(5)]
    await spin(10)
    source.gate.set()
    results = await asyncio.gather(*readers)
    assert source.calls == 1
    assert all(not stale for _, stale in results)
    await hub.aclose()


async def test_a_failed_refresh_serves_older_data_as_stale() -> None:
    time, source = FakeTime(), Source()
    hub = make_hub(source, time)
    await hub.read("f")
    time.advance(31)
    source.error = ProviderError("yahoo: HTTP 500")
    snap, stale = await hub.read("f")
    assert stale and snap.failed
    assert snap.quotes["A"].price == Decimal(1)
    time.advance(5)
    _, stale = await hub.read("f")  # not retried before the age limit
    assert stale and source.calls == 2
    source.error = None
    time.advance(30)
    snap, stale = await hub.read("f")
    assert not snap.failed and snap.quotes["A"].price == Decimal(3)
    assert stale and snap.partial  # S1 was left out of the new answer: still served, as stale
    await hub.aclose()


async def test_an_unforeseen_error_is_a_failed_refresh_too() -> None:
    time, source = FakeTime(), Source()
    source.error = ValueError("odd answer")
    hub = make_hub(source, time)
    snap, stale = await hub.read("f")
    assert stale and snap.quotes == {} and snap.fetched_at is None
    await hub.aclose()


async def test_a_slow_refresh_answers_stale_and_finishes_later() -> None:
    time, source = FakeTime(), Source()
    source.gate = asyncio.Event()
    hub = make_hub(source, time, wait_s=0.01)
    snap, stale = await hub.read("f")
    assert stale and snap.quotes == {}
    source.gate.set()
    await spin(10)
    snap, stale = await hub.read("f")
    assert not stale and snap.quotes["A"].price == Decimal(1)
    assert source.calls == 1
    await hub.aclose()


async def test_the_poller_refreshes_while_watched_and_stops_when_idle() -> None:
    time, source = FakeTime(), Source()
    hub = make_hub(source, time, max_age=5.0, fake_sleep=True)
    await hub.read("f")
    assert hub.polling == {"f"}
    await spin(400)
    assert hub.polling == frozenset()
    calls = source.calls
    assert 30 <= calls <= 40  # one refresh every 5 s for the 3 idle minutes, then nothing
    await spin(50)
    assert source.calls == calls
    await hub.read("f")  # a new read starts a new poller
    assert hub.polling == {"f"}
    await hub.aclose()
    assert hub.polling == frozenset()


async def test_close_cancels_a_refresh_in_flight() -> None:
    time, source = FakeTime(), Source()
    source.gate = asyncio.Event()
    hub = make_hub(source, time, wait_s=0.01)
    await hub.read("f")
    await hub.aclose()
    assert hub.snapshot("f").checked_at is None


async def test_unknown_feed() -> None:
    hub = make_hub(Source(), FakeTime())
    with pytest.raises(KeyError):
        await hub.read("nope")


async def test_cache_fresh_stale_and_single_flight() -> None:
    time = FakeTime()
    cache: TtlCache[int] = TtlCache(now=time.now)
    calls = 0

    async def load() -> int:
        nonlocal calls
        calls += 1
        await asyncio.sleep(0)
        return calls

    first = await asyncio.gather(*(cache.get("k", 60, load, wait_s=1) for _ in range(3)))
    assert first == [1, 1, 1] and calls == 1
    time.advance(30)
    assert await cache.get("k", 60, load, wait_s=1) == 1
    time.advance(31)
    assert await cache.get("k", 60, load, wait_s=1) == 2
    assert cache.peek("k", 1) == 2 and cache.peek("other", 1) is None
    await cache.aclose()


async def test_cache_failure_keeps_the_older_value() -> None:
    time = FakeTime()
    cache: TtlCache[int] = TtlCache(now=time.now)

    async def good() -> int:
        return 7

    async def bad() -> int:
        raise ProviderError("down")

    async def odd() -> int:
        raise ValueError("odd")

    assert await cache.get("k", 60, bad, wait_s=1) is None
    assert await cache.get("k", 60, good, wait_s=1) == 7
    time.advance(61)
    assert await cache.get("k", 60, bad, wait_s=1) == 7
    assert await cache.get("k", 60, odd, wait_s=1) == 7


async def test_cache_slow_load_returns_the_older_value_and_fills_later() -> None:
    time = FakeTime()
    cache: TtlCache[int] = TtlCache(now=time.now)
    gate = asyncio.Event()

    async def slow() -> int:
        await gate.wait()
        return 9

    assert await cache.get("k", 60, slow, wait_s=0.01) is None
    gate.set()
    await spin(10)
    assert cache.last("k") == 9


def test_cache_evicts_the_oldest_beyond_its_size() -> None:
    time = FakeTime()
    cache: TtlCache[int] = TtlCache(now=time.now, max_items=10)
    for i in range(11):
        time.advance(1)
        cache.put(i, i)
    assert cache.last(0) is None and cache.last(10) == 10
