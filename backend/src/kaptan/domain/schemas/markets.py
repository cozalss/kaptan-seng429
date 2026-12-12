"""Mirror of kaptan-panel/src/lib/domain/markets.ts (Piyasalar: quotes, lists, charts, heatmap, search, watch)."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from kaptan.domain.schemas._base import IsoDateTime, KModel, NonNegInt
from kaptan.domain.schemas.common import EventType

__all__ = [
    "ChartRange",
    "HeatmapItem",
    "HeatmapSector",
    "KaptanMarks",
    "ListSegment",
    "MarketBadge",
    "MarketBadgeKind",
    "MarketChart",
    "MarketChartEvent",
    "MarketChartPoint",
    "MarketCode",
    "MarketCurrency",
    "MarketHeatmap",
    "MarketList",
    "MarketOverview",
    "MarketQuote",
    "MarketSearchHit",
    "MarketSearchResult",
    "MarketSegment",
    "MarketSparklines",
    "MarketStateName",
    "MarketWatchKey",
    "MarketWatchList",
]

MarketSegment = Literal["bist", "abd", "kripto", "doviz", "endeks"]
ListSegment = Literal["izlediklerim", "bist", "abd", "kripto", "doviz"]
MarketStateName = Literal["open", "closed", "pre", "post", "always"]
MarketCurrency = Literal["TRY", "USD"]
MarketBadgeKind = Literal["tedbir", "brut_takas", "aciga_satis_yasak", "kredili_yasak", "tek_fiyat", "durdurma"]
ChartRange = Literal["1g", "1h", "1a", "3a", "1y", "5y"]
MarketCode = Annotated[str, Field(pattern=r"^[A-Z0-9-]{1,10}$")]


class MarketBadge(KModel):
    kind: MarketBadgeKind
    label_tr: str


class KaptanMarks(KModel):
    pending_proposal: bool
    kap_today: NonNegInt
    held: bool


class MarketQuote(KModel):
    segment: MarketSegment
    code: MarketCode
    name: str
    currency: MarketCurrency
    price: float | None
    change: float | None
    change_pct: float | None
    day_high: float | None
    day_low: float | None
    volume: float | None
    turnover: float | None
    year_high: float | None
    year_low: float | None
    market_cap: float | None
    as_of: IsoDateTime | None
    market_state: MarketStateName
    sector: str | None
    badges: list[MarketBadge]
    kaptan: KaptanMarks | None
    watched: bool


class MarketOverview(KModel):
    items: list[MarketQuote]
    updated_at: IsoDateTime


class MarketList(KModel):
    segment: ListSegment
    items: list[MarketQuote]
    updated_at: IsoDateTime
    stale: bool


class MarketSparklines(KModel):
    series: dict[str, list[float]]


class MarketChartPoint(KModel):
    t: IsoDateTime
    v: float


class MarketChartEvent(KModel):
    t: IsoDateTime
    disclosure_index: int
    title: str
    event_type: EventType | None


class MarketChart(KModel):
    range: ChartRange
    currency: MarketCurrency
    prev_close: float | None
    points: list[MarketChartPoint]
    events: list[MarketChartEvent]


class HeatmapItem(KModel):
    code: MarketCode
    name: str
    market_cap: float
    change_pct: float | None


class HeatmapSector(KModel):
    name: str
    items: list[HeatmapItem]


class MarketHeatmap(KModel):
    updated_at: IsoDateTime
    sectors: list[HeatmapSector]


class MarketSearchHit(KModel):
    segment: MarketSegment
    code: MarketCode
    name: str
    exchange_tr: str


class MarketSearchResult(KModel):
    results: list[MarketSearchHit]


class MarketWatchKey(KModel):
    segment: MarketSegment
    code: MarketCode


class MarketWatchList(KModel):
    items: list[MarketWatchKey]
