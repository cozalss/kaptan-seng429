"""Mirror of kaptan-panel/src/lib/domain/basket.ts (GET /me/month-basket, the monthly MLV list)."""

from __future__ import annotations

from typing import Literal

from kaptan.domain.schemas._base import IsoDate, KModel, Ticker


class BasketItem(KModel):
    ticker: Ticker
    name: str
    weight: float
    status: Literal["new", "kept"]


class BasketLeft(KModel):
    ticker: Ticker
    name: str


class MonthBasket(KModel):
    strategy: str
    as_of: IsoDate | None
    signal_day: IsoDate | None
    next_rebalance: IsoDate | None
    previous_as_of: IsoDate | None
    items: list[BasketItem]
    left: list[BasketLeft]
    pool_n: int
    data_note_tr: str | None
