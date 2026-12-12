"""The markets' internal value types: a provider quote, a chart series, a search hit. Decimal inside."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Final, Literal

Segment = Literal["bist", "abd", "kripto", "doviz", "endeks"]
ListSegment = Literal["izlediklerim", "bist", "abd", "kripto", "doviz"]
MarketState = Literal["open", "closed", "pre", "post", "always"]
Feed = Literal["bist", "abd", "kripto", "doviz"]
Currency = Literal["TRY", "USD"]

SEGMENTS: Final[tuple[Segment, ...]] = ("bist", "abd", "kripto", "doviz", "endeks")
FEEDS: Final[tuple[Feed, ...]] = ("bist", "abd", "kripto", "doviz")
CODE_RE: Final = re.compile(r"^[A-Z0-9-]{1,10}$")
BIST_SHARE_RE: Final = re.compile(r"^[A-Z0-9]{3,6}$")


@dataclass(frozen=True, slots=True)
class Quote:
    """One instrument's latest numbers as a provider gave them (every number may be absent)."""

    symbol: str
    price: Decimal | None
    change: Decimal | None = None
    change_pct: Decimal | None = None
    prev_close: Decimal | None = None
    day_high: Decimal | None = None
    day_low: Decimal | None = None
    volume: Decimal | None = None
    turnover: Decimal | None = None
    year_high: Decimal | None = None
    year_low: Decimal | None = None
    market_cap: Decimal | None = None
    as_of: datetime | None = None
    name: str | None = None
    currency: str | None = None


@dataclass(frozen=True, slots=True)
class Point:
    t: datetime
    v: Decimal


@dataclass(frozen=True, slots=True)
class Series:
    """A chart line, oldest first; `prev_close` is the level before the first point (None when unknown)."""

    points: tuple[Point, ...]
    prev_close: Decimal | None = None


EMPTY_SERIES: Final = Series(())


@dataclass(frozen=True, slots=True)
class SearchHit:
    segment: Segment
    code: str
    name: str
    exchange_tr: str


def dec(value: Any) -> Decimal | None:
    """A finite Decimal from a JSON number or numeric string; None for anything else. Pure."""
    if value is None or isinstance(value, bool):
        return None
    try:
        out = Decimal(str(value))
    except InvalidOperation:
        return None
    return out if out.is_finite() else None


def epoch_s(value: Any) -> datetime | None:
    """Unix seconds → aware UTC datetime; None for a missing or bad value."""
    if value is None or isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return datetime.fromtimestamp(int(value), UTC)


def text(value: Any) -> str | None:
    """A non-empty stripped string, else None."""
    if not isinstance(value, str):
        return None
    return value.strip() or None
