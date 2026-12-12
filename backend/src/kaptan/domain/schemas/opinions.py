"""Mirror of kaptan-panel/src/lib/domain/opinions.ts (Kurumlar ne diyor?: houses' opinions and consensus)."""

from __future__ import annotations

from typing import Literal

from kaptan.domain.schemas._base import IsoDate, IsoDateTime, KModel, NonNegInt
from kaptan.domain.schemas.markets import MarketCode, MarketCurrency

__all__ = [
    "Consensus",
    "ConsensusSource",
    "Opinion",
    "OpinionChange",
    "OpinionChangeFilter",
    "OpinionRating",
    "OpinionSegment",
    "OpinionSource",
    "OpinionsFeed",
    "StockOpinions",
]

OpinionSegment = Literal["bist", "abd"]
OpinionSource = Literal["isyatirim", "hedeffiyat", "yahoo"]
OpinionRating = Literal["olumlu", "notr", "olumsuz", "gorus_yok"]
OpinionChange = Literal["up", "down", "init", "same"]
OpinionChangeFilter = Literal["all", "up", "down"]
ConsensusSource = Literal["yahoo", "hedeffiyat"]


class Opinion(KModel):
    segment: OpinionSegment
    code: MarketCode
    name: str
    source: OpinionSource
    institution: str
    rating_raw: str
    rating: OpinionRating
    target: float | None
    currency: MarketCurrency
    date: IsoDate
    price_on_date: float | None
    prior_rating_raw: str | None
    prior_target: float | None
    change: OpinionChange | None
    url: str
    old: bool
    summary_tr: str


class Consensus(KModel):
    source: ConsensusSource
    as_of: IsoDate
    count: NonNegInt
    positive: NonNegInt
    neutral: NonNegInt
    negative: NonNegInt
    target_low: float | None
    target_mid: float | None
    target_high: float | None
    currency: MarketCurrency


class OpinionsFeed(KModel):
    updated_at: IsoDateTime | None
    items: list[Opinion]


class StockOpinions(KModel):
    code: MarketCode
    name: str
    price: float | None
    currency: MarketCurrency
    consensus: list[Consensus]
    opinions: list[Opinion]
