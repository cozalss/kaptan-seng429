"""Piyasalar: BIST, US stocks, crypto, FX and gold (kaptan.markets).

    GET    /markets/overview                      -> MarketOverview    header strip: XU100 SPX NDX BTC USDTRY ALTIN
    GET    /markets/list?segment=                 -> MarketList        izlediklerim|bist|abd|kripto|doviz; `stale` when
                                                                       the last refresh failed and older data is served
    GET    /markets/sparklines?ids=bist:THYAO,…   -> MarketSparklines  ≤ 40 ids; last session's closes ([] = unknown)
    GET    /markets/quote/{segment}/{code}        -> MarketQuote       404 `not_found` "Bu sembolü bulamadım.";
                                                                       503 `provider_unavailable` when only a provider
                                                                       could tell and it cannot answer now
    GET    /markets/chart/{segment}/{code}?range= -> MarketChart       1g|1h|1a|3a|1y|5y; KAP events for BIST shares
    GET    /markets/heatmap                       -> MarketHeatmap     BIST shares by sector, sized by market cap
    GET    /markets/search?q=                     -> MarketSearchResult  q 1–40 letters, ≤ 12 results
    PUT    /markets/watch/{segment}/{code}        -> MarketWatchList   star (BIST: the company watchlist; 409 at 50)
    DELETE /markets/watch/{segment}/{code}        -> MarketWatchList   un-star

Handlers read the in-memory market hub (see kaptan/markets/hub.py); they never wait on a provider for more than
four seconds a step. They take no `Conn`: each database step borrows a pooled connection (`DbDep`) and gives it
back before any provider is awaited. The hub lives on the app (one per process) and is closed by this router's
lifespan.
"""

from __future__ import annotations

import re
from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends, Path, Query, Request

from kaptan.api.deps import ClockDep, CurrentUser
from kaptan.api.errors import ApiError
from kaptan.domain.schemas.markets import (
    ChartRange,
    ListSegment,
    MarketChart,
    MarketHeatmap,
    MarketList,
    MarketOverview,
    MarketQuote,
    MarketSearchResult,
    MarketSegment,
    MarketSparklines,
    MarketWatchList,
)
from kaptan.markets import service
from kaptan.markets.runtime import Markets, lifespan, markets_of
from kaptan.markets.service import Db

router = APIRouter(tags=["markets"], lifespan=lifespan)

MAX_SPARK_IDS: Final = 40
#: 40 ids of the longest shape ("kripto:" + 10 letters) with their commas fit.
MAX_IDS_LEN: Final = 800
SPARK_ID: Final = re.compile(r"^(bist|abd|kripto|doviz|endeks):([A-Z0-9-]{1,10})$")
NOT_FOUND: Final = "Bu sembolü bulamadım."
Code = Annotated[str, Path(pattern=r"^[A-Z0-9-]{1,10}$")]


async def markets_dep(request: Request) -> Markets:
    """Async on purpose: it runs on the event loop (a sync dependency runs in a thread), and `markets_of` has no
    await between its check and its set, so concurrent first requests build exactly one hub."""
    return markets_of(request.app)


def db_dep(request: Request) -> Db:
    """Opens pooled connections for one request's database steps (see kaptan/markets/service.py)."""
    opener: Db = request.app.state.pool.connection
    return opener


MarketsDep = Annotated[Markets, Depends(markets_dep)]
DbDep = Annotated[Db, Depends(db_dep)]


def not_found() -> ApiError:
    return ApiError(404, "not_found", NOT_FOUND)


def parse_ids(raw: str) -> list[tuple[str, str]]:
    """`bist:THYAO,abd:AAPL` → keys (duplicates dropped); ValueError with a Turkish sentence when malformed."""
    parts = list(dict.fromkeys(p.strip() for p in raw.split(",") if p.strip()))
    if not parts:
        raise ValueError("En az bir sembol gerekli.")
    if len(parts) > MAX_SPARK_IDS:
        raise ValueError(f"En çok {MAX_SPARK_IDS} sembol sorulabilir.")
    keys = []
    for part in parts:
        match = SPARK_ID.fullmatch(part)
        if match is None:
            raise ValueError(f"Geçersiz sembol: {part[:24]}")
        keys.append((match.group(1), match.group(2)))
    return keys


@router.get("/markets/overview", response_model=MarketOverview)
async def overview(user: CurrentUser, db: DbDep, clock: ClockDep, m: MarketsDep) -> Any:
    return await service.overview(db, m, clock.now())


@router.get("/markets/list", response_model=MarketList)
async def market_list(
    user: CurrentUser, db: DbDep, clock: ClockDep, m: MarketsDep, segment: Annotated[ListSegment, Query()]
) -> Any:
    return await service.market_list(db, m, segment, clock.now())


@router.get("/markets/sparklines", response_model=MarketSparklines)
async def sparklines(user: CurrentUser, m: MarketsDep, ids: Annotated[str, Query(max_length=MAX_IDS_LEN)]) -> Any:
    try:
        keys = parse_ids(ids)
    except ValueError as exc:
        raise ApiError(422, "validation", str(exc)) from exc
    return await service.sparklines(m, keys)


@router.get("/markets/quote/{segment}/{code}", response_model=MarketQuote)
async def quote(
    segment: MarketSegment, code: Code, user: CurrentUser, db: DbDep, clock: ClockDep, m: MarketsDep
) -> Any:
    doc = await service.quote(db, m, segment, code, clock.now())
    if doc is None:
        raise not_found()
    return doc


@router.get("/markets/chart/{segment}/{code}", response_model=MarketChart)
async def chart(
    segment: MarketSegment,
    code: Code,
    user: CurrentUser,
    db: DbDep,
    clock: ClockDep,
    m: MarketsDep,
    range_: Annotated[ChartRange, Query(alias="range")] = "1g",
) -> Any:
    doc = await service.chart(db, m, segment, code, range_, clock.now())
    if doc is None:
        raise not_found()
    return doc


@router.get("/markets/heatmap", response_model=MarketHeatmap)
async def heatmap(user: CurrentUser, db: DbDep, clock: ClockDep, m: MarketsDep) -> Any:
    return await service.heatmap(db, m, clock.now())


@router.get("/markets/search", response_model=MarketSearchResult)
async def search(
    user: CurrentUser, db: DbDep, m: MarketsDep, q: Annotated[str, Query(min_length=1, max_length=40)]
) -> Any:
    if not q.strip():
        raise ApiError(422, "validation", "Aranacak bir şey yaz.")
    return {"results": await service.find_symbols(db, m, q)}


@router.put("/markets/watch/{segment}/{code}", response_model=MarketWatchList)
async def watch(
    segment: MarketSegment, code: Code, user: CurrentUser, db: DbDep, clock: ClockDep, m: MarketsDep
) -> Any:
    doc = await service.put_watch(db, m, segment, code, uid=user.uid, now=clock.now())
    if doc is None:
        raise not_found()
    return doc


@router.delete("/markets/watch/{segment}/{code}", response_model=MarketWatchList)
async def unwatch(segment: MarketSegment, code: Code, user: CurrentUser, db: DbDep, clock: ClockDep) -> Any:
    return await service.delete_watch(db, segment, code, uid=user.uid, now=clock.now())
