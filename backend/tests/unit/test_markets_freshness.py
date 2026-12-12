"""Old prices are never re-stamped as fresh; the app builds one hub however many first requests arrive at once."""

from __future__ import annotations

import asyncio
import inspect
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import pytest

from kaptan.api.routers import markets as markets_router
from kaptan.markets import runtime
from kaptan.markets.hub import CARRY_MIN_S, FeedSpec, MarketHub
from kaptan.markets.models import Quote


class Time:
    def __init__(self) -> None:
        self.at = datetime(2026, 12, 12, 9, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self.at

    def advance(self, seconds: float) -> None:
        self.at += timedelta(seconds=seconds)


class Answers:
    """Each call answers the next set of symbols (the last one repeats)."""

    def __init__(self, *rounds: set[str]) -> None:
        self.rounds = list(rounds)

    async def __call__(self) -> Mapping[str, Quote]:
        symbols = self.rounds.pop(0) if len(self.rounds) > 1 else self.rounds[0]
        return {s: Quote(s, Decimal(1)) for s in symbols}


def hub_of(answers: Answers, time: Time, **spec: Any) -> MarketHub:
    return MarketHub({"f": FeedSpec(answers, lambda _now: 30.0, **spec)}, now=time.now)


async def test_a_refresh_missing_a_known_symbol_is_stale_and_keeps_its_old_time() -> None:
    time = Time()
    hub = hub_of(Answers({"A", "B"}, {"A"}), time)
    first, stale = await hub.read("f")
    assert not stale
    time.advance(31)
    snap, stale = await hub.read("f")
    assert stale  # B came back from nobody: served, but not as fresh
    assert snap.seen["B"] == first.fetched_at and snap.seen["A"] == time.at
    assert "B" in snap.quotes
    await hub.aclose()


async def test_a_vanished_symbol_is_dropped_after_the_carry_limit() -> None:
    time = Time()
    hub = hub_of(Answers({"A", "B"}, {"A"}), time)
    await hub.read("f")
    time.advance(CARRY_MIN_S + 1)
    snap, stale = await hub.read("f")
    assert not stale and set(snap.quotes) == {"A"}
    await hub.aclose()


async def test_symbols_no_longer_expected_go_at_once() -> None:
    time = Time()
    expected = {"A", "B"}
    hub = hub_of(Answers({"A", "B"}, {"A"}), time, expected=lambda: expected)
    await hub.read("f")
    expected.discard("B")
    time.advance(31)
    snap, stale = await hub.read("f")
    assert not stale and set(snap.quotes) == {"A"}
    await hub.aclose()


async def test_an_empty_answer_does_not_move_the_update_time() -> None:
    time = Time()
    hub = hub_of(Answers({"A"}, set()), time)
    first, _ = await hub.read("f")
    time.advance(31)
    snap, stale = await hub.read("f")
    assert stale and snap.fetched_at == first.fetched_at and snap.checked_at == time.at
    await hub.aclose()


async def test_concurrent_first_requests_build_one_hub(monkeypatch: pytest.MonkeyPatch) -> None:
    assert inspect.iscoroutinefunction(markets_router.markets_dep)  # on the loop: no thread can race the check
    built: list[runtime.Markets] = []
    real = runtime.build_markets

    def counting(**kwargs: Any) -> runtime.Markets:
        built.append(real(**kwargs))
        return built[-1]

    monkeypatch.setattr(runtime, "build_markets", counting)
    state = SimpleNamespace(settings=SimpleNamespace(prices_live=False), clock=SimpleNamespace(now=Time().now))
    app = SimpleNamespace(state=state)
    request: Any = SimpleNamespace(app=app)
    found = await asyncio.gather(*(markets_router.markets_dep(request) for _ in range(5)))
    assert len(built) == 1 and all(m is built[0] for m in found)
    await built[0].aclose()
