"""Simulation: a typed-in KAP notice through the real agent graph, nothing recorded (the panel's /simulation).

    GET  /simulation/options  -> {"subjects": [{"subject", "route"}]}
    GET  /simulation/readiness -> can a simulation reach the models and the rules now (kaptan.simulation.readiness)
    POST /simulation/run      -> application/x-ndjson, one JSON event per line:
         {"type": "accepted", "run_id", "received_at", "at_ms": 0}
         {"type": "step", "at_ms", "step": TraceStep}        one per finished graph node, as it finishes
         {"type": "result", "at_ms", "explain": Explain}     the run's document (never stored)
         {"type": "error", "detail"}                          a Turkish sentence; nothing was written

Signed in = allowed, like every endpoint. One simulation at a time per API process (409 otherwise): each one spends
real model calls. What keeps it apart from the real system is documented in kaptan.simulation.run.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import Field, field_validator

from kaptan.agents.tools import NoTools
from kaptan.api.deps import CurrentUser, SettingsDep
from kaptan.api.errors import ApiError
from kaptan.domain.schemas._base import KModel, Ticker
from kaptan.simulation.check import NOT_A_NOTICE, issuer_name, looks_like_a_notice, unknown_ticker_sentence
from kaptan.simulation.readiness import read_readiness
from kaptan.simulation.run import SUBJECTS, Notice, SimDeps, simulate, subject_options

router = APIRouter(tags=["simulation"])

BUSY: Final = "Şu an başka bir simülasyon çalışıyor. O bitince yeniden başlat."
DB_DOWN: Final = "Hazırlık durumu okunamadı: KAPtan'ın kayıtlarına şu an ulaşılamıyor."
NO_MODEL: Final = (
    "Model sağlayıcısı ayarlı değil (GEMINI / DEEPSEEK / GROQ anahtarı yok): simülasyon gerçek modelle çalışır."
)
_lock = asyncio.Lock()
_providers: dict[int, Any] = {}


class SimulationIn(KModel):
    ticker: Ticker
    company_name: str = Field(min_length=2, max_length=120)
    subject: str
    title: str = Field(min_length=3, max_length=200)
    text: str = Field(min_length=20, max_length=12_000)

    @field_validator("ticker", mode="before")
    @classmethod
    def _upper(cls, v: Any) -> Any:
        return v.strip().upper() if isinstance(v, str) else v

    @field_validator("subject")
    @classmethod
    def _known_subject(cls, v: str) -> str:
        if v not in SUBJECTS:
            raise ValueError("Bu bildirim kategorisi listede yok.")
        return v

    @field_validator("company_name", "title", "text")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Bu alan boş olamaz.")
        return v.strip()


def simulation_deps(request: Request, settings: SettingsDep) -> SimDeps:
    """The live model chain *without* a response cache (kaptan.llm.factory, use_cache=False), one per process.

    The providers' daily counters are the shared Redis ones: a simulation's calls count against the real limits."""
    from kaptan.llm.factory import build_live_provider
    from kaptan.settings import has_llm_provider

    if not has_llm_provider(settings):
        raise ApiError(503, "no_model", NO_MODEL)
    redis = getattr(request.app.state, "redis", None)
    slot = id(redis)
    if slot not in _providers:
        _providers[slot] = build_live_provider(settings, redis=redis, use_cache=False)
    return SimDeps(provider=_providers[slot], tools=NoTools())


SimDepsDep = Annotated[SimDeps, Depends(simulation_deps)]


@router.get("/simulation/options")
async def options(user: CurrentUser) -> dict[str, Any]:
    return {"subjects": subject_options()}


@router.get("/simulation/readiness")
async def readiness(request: Request, user: CurrentUser, settings: SettingsDep) -> dict[str, Any]:
    from psycopg import Error as PgError
    from psycopg_pool import PoolTimeout

    from kaptan.settings import has_llm_provider

    try:
        async with request.app.state.pool.connection(timeout=3.0) as conn:
            return await read_readiness(conn, datetime.now(UTC), model=has_llm_provider(settings))
    except (PgError, PoolTimeout, OSError) as exc:
        raise ApiError(503, "db_down", DB_DOWN) from exc


async def _checked(request: Request, body: SimulationIn) -> Notice:
    """The front door (kaptan.simulation.check): a known company, a text that reads like a notice; no model call yet."""
    from psycopg import Error as PgError
    from psycopg_pool import PoolTimeout

    if not looks_like_a_notice(body.text):
        raise ApiError(422, "not_a_notice", NOT_A_NOTICE)
    try:
        async with request.app.state.pool.connection(timeout=3.0) as conn:
            name = await issuer_name(conn, body.ticker)
    except (PgError, PoolTimeout, OSError) as exc:
        raise ApiError(503, "db_down", DB_DOWN) from exc
    if name is None:
        raise ApiError(422, "unknown_ticker", unknown_ticker_sentence(body.ticker))
    return Notice(body.ticker, name, body.subject, body.title, body.text)


@router.post("/simulation/run")
async def run(
    request: Request, body: SimulationIn, user: CurrentUser, settings: SettingsDep, deps: SimDepsDep
) -> StreamingResponse:
    if _lock.locked():
        raise ApiError(409, "busy", BUSY)
    notice = await _checked(request, body)
    now = datetime.now(UTC)

    async def lines() -> AsyncIterator[str]:
        async with _lock:
            async for event in simulate(settings, notice, deps, now):
                yield json.dumps(event, ensure_ascii=False, default=str) + "\n"

    headers = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    return StreamingResponse(lines(), media_type="application/x-ndjson", headers=headers)
