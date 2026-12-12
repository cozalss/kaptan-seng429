"""Detail charts and row sparklines: which provider call draws which range, and for how long it is kept.

| range | Yahoo (range / interval) | Binance (interval × bars) | kept    |
|-------|--------------------------|---------------------------|---------|
| 1g    | 1d / 5m (the last session) | 5m × 288 (24 hours)     | 1 min   |
| 1h    | 5d / 15m                 | 1h × 168                  | 15 min  |
| 1a    | 1mo / 1h                 | 4h × 180                  | 1 hour  |
| 3a    | 3mo / 1d                 | 1d × 92                   | 1 hour  |
| 1y    | 1y / 1d                  | 1d × 365                  | 1 hour  |
| 5y    | 5y / 1wk                 | 1w × 261                  | 1 hour  |

Coins draw from their USDT pair; gold from the PAXG pairs (gram = PAXGTRY ÷ 31.1034768), whose 24/7 line can
drift a little from the spot headline; the detail chart is therefore scaled so its last point is the headline
(`anchored`, only for a gap under 3 %: the shape and the percentages stay the PAXG line's).
Sparklines are the last session's 5-minute closes (Yahoo spark, 20 a call) or the last 24 hours at
15 minutes (Binance), kept 5 minutes.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from datetime import timedelta
from decimal import Decimal
from functools import partial
from typing import Final, Literal

from kaptan.markets import binance
from kaptan.markets.cache import TtlCache
from kaptan.markets.catalog import Instrument
from kaptan.markets.models import EMPTY_SERIES, Point, Series
from kaptan.markets.net import Net, ProviderError
from kaptan.markets.yahoo_chart import fetch_chart
from kaptan.markets.yahoo_spark import fetch_spark

log = logging.getLogger("kaptan.markets")

ChartRange = Literal["1g", "1h", "1a", "3a", "1y", "5y"]
YAHOO_RANGES: Final[dict[str, tuple[str, str]]] = {
    "1g": ("1d", "5m"), "1h": ("5d", "15m"), "1a": ("1mo", "1h"), "3a": ("3mo", "1d"), "1y": ("1y", "1d"),
    "5y": ("5y", "1wk"),
}  # fmt: skip
BINANCE_RANGES: Final[dict[str, tuple[str, int]]] = {
    "1g": ("5m", 288), "1h": ("1h", 168), "1a": ("4h", 180), "3a": ("1d", 92), "1y": ("1d", 365), "5y": ("1w", 261),
}  # fmt: skip
CHART_MAX_AGE_S: Final[dict[str, float]] = {"1g": 60.0, "1h": 900.0, "1a": 3600.0, "3a": 3600.0, "1y": 3600.0}
LONG_MAX_AGE_S: Final = 3600.0
#: How far back a range reaches, for the disclosure window when the chart has no point.
RANGE_SPAN: Final[dict[str, timedelta]] = {
    "1g": timedelta(days=1), "1h": timedelta(days=7), "1a": timedelta(days=31), "3a": timedelta(days=92),
    "1y": timedelta(days=366), "5y": timedelta(days=5 * 366),
}  # fmt: skip
SPARK_MAX_AGE_S: Final = 300.0
#: The largest last-point-to-headline gap `anchored` closes (a drift, not a different market).
ANCHOR_MAX_GAP: Final = Decimal("0.03")
SPARK_KLINES: Final = ("15m", 96)


def _why(exc: Exception) -> str:
    """A provider error's own (safe) words, else only the exception's class."""
    return str(exc) if isinstance(exc, ProviderError) else type(exc).__name__


def chart_max_age(range_: str) -> float:
    return CHART_MAX_AGE_S.get(range_, LONG_MAX_AGE_S)


def scaled(series: Series, divisor: Decimal | None) -> Series:
    """Every level divided by `divisor` (gram gold from an ounce line). Pure."""
    if divisor is None:
        return series
    points = tuple(Point(p.t, p.v / divisor) for p in series.points)
    prev = None if series.prev_close is None else series.prev_close / divisor
    return Series(points, prev)


def anchored(series: Series, price: Decimal | None) -> Series:
    """The line scaled so it ends on `price` (gold's PAXG line against the spot headline). Pure.

    Unchanged when there is no price, no line, a zero last point or a gap of `ANCHOR_MAX_GAP` or more.
    """
    if price is None or not series.points or series.points[-1].v == 0:
        return series
    factor = price / series.points[-1].v
    if abs(factor - 1) >= ANCHOR_MAX_GAP:
        return series
    points = tuple(Point(p.t, p.v * factor) for p in series.points)
    prev = None if series.prev_close is None else series.prev_close * factor
    return Series(points, prev)


async def load_chart(net: Net | None, inst: Instrument, range_: str) -> Series:
    if net is None:
        return EMPTY_SERIES
    if inst.chart == "binance":
        interval, limit = BINANCE_RANGES[range_]
        series = await binance.fetch_klines(net, inst.chart_symbol, interval, limit)
    else:
        yahoo_range, interval = YAHOO_RANGES[range_]
        series = await fetch_chart(net, inst.chart_symbol, yahoo_range, interval)
    return scaled(series, inst.chart_divisor)


class Sparks:
    """Row sparklines by `segment:code`, batched per provider, one load per key at a time."""

    def __init__(self, net: Net | None, cache: TtlCache[tuple[Decimal, ...]]) -> None:
        self._net = net
        self._cache = cache
        self._inflight: dict[str, asyncio.Task[None]] = {}

    async def _yahoo(self, items: Sequence[Instrument]) -> None:
        assert self._net is not None
        try:
            lines = await fetch_spark(self._net, [i.chart_symbol for i in items])
        except Exception as exc:  # a provider failure (or an answer we did not foresee): rows stay without a line
            log.warning("markets sparklines: %s", _why(exc))
            return
        for inst in items:
            line = lines.get(inst.chart_symbol)
            self._cache.put(inst.key, () if line is None else line.closes)

    async def _binance(self, inst: Instrument) -> None:
        assert self._net is not None
        try:
            series = await binance.fetch_klines(self._net, inst.chart_symbol, *SPARK_KLINES)
        except Exception as exc:  # as above
            log.warning("markets sparklines %s: %s", inst.key, _why(exc))
            return
        self._cache.put(inst.key, tuple(p.v for p in scaled(series, inst.chart_divisor).points))

    async def _load(self, items: Sequence[Instrument]) -> None:
        yahoo = [i for i in items if i.chart == "yahoo"]
        if yahoo:
            await self._yahoo(yahoo)
        for inst in items:
            if inst.chart == "binance":
                await self._binance(inst)

    def _start(self, items: Sequence[Instrument]) -> list[asyncio.Task[None]]:
        missing = [i for i in items if self._cache.peek(i.key, SPARK_MAX_AGE_S) is None]
        new = [i for i in missing if i.key not in self._inflight]
        if new and self._net is not None:
            task = asyncio.get_running_loop().create_task(self._load(new))
            for inst in new:
                self._inflight[inst.key] = task
            task.add_done_callback(partial(self._forget, [i.key for i in new]))
        return list({id(t): t for t in (self._inflight.get(i.key) for i in missing) if t is not None}.values())

    def _forget(self, keys: list[str], _task: asyncio.Task[None]) -> None:
        for key in keys:
            self._inflight.pop(key, None)

    async def get(self, items: Sequence[Instrument], *, wait_s: float) -> dict[str, list[float]]:
        """Closes per key; what is not loaded within `wait_s` comes back empty and keeps loading."""
        tasks = self._start(items)
        if tasks:
            await asyncio.wait(tasks, timeout=wait_s)
        return {i.key: [float(v) for v in self._cache.last(i.key) or ()] for i in items}

    async def aclose(self) -> None:
        tasks = list(set(self._inflight.values()))
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
