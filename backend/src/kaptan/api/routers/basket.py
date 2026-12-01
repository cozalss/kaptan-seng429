"""The monthly model basket (docs/proje/faktor-stratejileri.md, MLV-N10-L200).

    GET /me/month-basket -> MonthBasket   this month's 10 stocks (momentum + calm, the 200 most traded, equal
                                          weight), each new or kept against last month's list, and the ones that
                                          left; `as_of` is the rebalance day whose close it was bought at,
                                          `next_rebalance` the last session of this month. No money amounts.
                                          Not enough stored prices: empty lists and `data_note_tr` says why.

Read-only; computed from the stored İş Yatırım prices on request and cached (kaptan.portfolio_model.live).
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from kaptan.api.deps import ClockDep, CurrentUser
from kaptan.db import Conn
from kaptan.domain.schemas.basket import MonthBasket
from kaptan.portfolio_model.live import month_basket

router = APIRouter(tags=["basket"])


@router.get("/me/month-basket", response_model=MonthBasket)
async def get_month_basket(user: CurrentUser, conn: Conn, clock: ClockDep) -> Any:
    return await month_basket(conn, clock.now())
