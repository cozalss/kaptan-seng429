"""Kurumlar ne diyor?: brokerage houses' published opinions (kaptan.opinions), read from the database only.

    GET /markets/opinions?market=bist|abd&change=all|up|down&limit=1..200  -> OpinionsFeed    newest first
    GET /markets/opinions/{segment}/{code}                                 -> StockOpinions  empty lists when no
                                                                                             house covers it
The daily jobs (kaptan/opinions/jobs.py) fill the tables; a page view never fetches anything.
"""

from __future__ import annotations

from typing import Annotated, Any, Final

from fastapi import APIRouter, Path, Query

from kaptan.api.deps import ClockDep, CurrentUser
from kaptan.api.errors import ApiError
from kaptan.db import Conn
from kaptan.domain.schemas.opinions import OpinionChangeFilter, OpinionSegment, OpinionsFeed, StockOpinions
from kaptan.opinions import reads
from kaptan.opinions.models import BIST_CODE_RE

router = APIRouter(tags=["opinions"])

DEFAULT_LIMIT: Final = 50
MAX_LIMIT: Final = 200
Code = Annotated[str, Path(pattern=r"^[A-Z0-9-]{1,10}$")]


@router.get("/markets/opinions", response_model=OpinionsFeed)
async def opinions_feed(
    user: CurrentUser,
    conn: Conn,
    clock: ClockDep,
    market: Annotated[OpinionSegment, Query()] = "bist",
    change: Annotated[OpinionChangeFilter, Query()] = "all",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
) -> Any:
    return await reads.feed(conn, market, change, limit, clock.now())


@router.get("/markets/opinions/{segment}/{code}", response_model=StockOpinions)
async def stock_opinions(segment: OpinionSegment, code: Code, user: CurrentUser, conn: Conn, clock: ClockDep) -> Any:
    if segment == "bist" and not BIST_CODE_RE.fullmatch(code):
        raise ApiError(422, "validation", "Geçersiz hisse kodu.")
    return await reads.stock(conn, segment, code, clock.now())
