"""One simulated KAP notice through the real agent graph, with nothing written anywhere.

    async for event in simulate(settings, notice, deps, now):   # the API streams these as NDJSON
        ...

What is the same as a real run (kaptan.agents.feed_run): the graph, its nodes and prompts, the live model chain, the
person's real desk (book, limits, rule thresholds, restrictions, watchlist), real prices, the event study and the
"benzer geçmiş bildirimler" search. What is different, and why nothing leaks into the real system:

- **Database**: a dedicated connection whose every transaction is `READ ONLY` (Postgres refuses any write), closed
  at the end. `persist_live`, the audit ledger, `record_prediction`, the day counters and `sync_usage` are never
  called; there is no `ops.agent_feed` row, so no worker ever picks the notice up.
- **Graph state**: a fresh in-memory checkpointer per simulation (never the Postgres checkpointer, never the
  process-wide memory saver), dropped with the simulation. The run stops at the approval `interrupt()` and is never
  resumed: no card reaches `trading.approvals`, no order or ticket is made.
- **Events**: nothing is published on the panel's SSE streams (`desk`, `feed`, `run:*`): the steps go back only
  to the caller, in this response.
- **LLM**: a provider of its own with *no response cache* (a simulation neither reads nor fills the shared cache,
  so every step is a real model call with its real latency). The daily request counters of the providers are the
  one thing shared on purpose: they guard the providers' real limits, which a simulation spends like any run.
- **Ids**: `run_id` is `sim-…` and the disclosure index is one no KAP notice has (SIM_INDEX).

The timeline is real: each step is sent when its node finishes, with the wall-clock milliseconds since the start
(`at_ms`) and the latency the model reported. Nothing is padded, re-timed or made up.
"""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final

from langgraph.checkpoint.memory import InMemorySaver

from kaptan.agents.context import DisclosureInput, RunContext, with_active_limits, with_active_rules
from kaptan.agents.explain import assemble
from kaptan.agents.feed_run import desk_for
from kaptan.agents.graph import compile_graph
from kaptan.agents.runner import AUDIT_STRATEGY_VERSION
from kaptan.agents.subject_map import SUBJECT_MAP, TABLE_VERSION
from kaptan.agents.tools import Toolbox
from kaptan.domain.schemas._base import iso_ms
from kaptan.eval.manifest import graph_version
from kaptan.ingest.subject_routes import DETAIL_ROUTES, route_for
from kaptan.llm.provider import LLMProvider
from kaptan.settings import Settings

log = logging.getLogger("kaptan.simulation")

#: A disclosure index no KAP notice has (real ones are seven digits): the event study and the similar-notice search
#: exclude "this" notice by index, so it must never match a real row.
SIM_INDEX: Final = 9_000_000_001
RUN_PREFIX: Final = "sim-"

#: The KAP subjects a person can pick: every subject the real feed hands to the agents (07 §2.2, subject_map.v1).
#: Noise, restriction notices and unknown subjects never reach the graph in the real system, so they are not offered.
SUBJECTS: Final[tuple[str, ...]] = (*SUBJECT_MAP, "Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim")


def subject_options() -> list[dict[str, str]]:
    """The subjects with the route the real system gives them (E1–E4 or `llm`: the Classifier reads it)."""
    return [{"subject": s, "route": route_for(s)} for s in SUBJECTS if route_for(s) in DETAIL_ROUTES]


@dataclass(frozen=True, slots=True)
class Notice:
    """What the person typed in."""

    ticker: str
    company_name: str
    subject: str
    title: str
    text: str


@dataclass(frozen=True, slots=True)
class SimDeps:
    """The model provider and the base toolbox (the API: the cache-less live chain and NoTools)."""

    provider: LLMProvider
    tools: Toolbox


def new_run_id() -> str:
    return f"{RUN_PREFIX}{uuid.uuid4().hex[:12]}"


def disclosure_input(notice: Notice, run_id: str, now: datetime) -> DisclosureInput:
    """The notice as the graph's DisclosureInput: published and available now, as if KAP had just sent it."""
    return DisclosureInput(
        run_id=run_id,
        disclosure_index=SIM_INDEX,
        ticker=notice.ticker,
        company_name=notice.company_name,
        subject=notice.subject,
        summary=notice.title,
        text_tr=notice.text,
        published_at=now,
        available_at=now,
        strategy_version=AUDIT_STRATEGY_VERSION,
        is_fixture=False,
    )


def disclosure_doc(notice: Notice, run_id: str, now: datetime) -> dict[str, Any]:
    """The DisclosureListItem the Explain document carries (it exists only in this response)."""
    route = route_for(notice.subject)
    at = iso_ms(now)
    return {
        "disclosure_index": SIM_INDEX,
        "disclosure_oid": run_id,
        "stock_codes": [notice.ticker],
        "related_stocks": [],
        "primary_ticker": notice.ticker,
        "company_name": notice.company_name,
        "disclosure_class": "ODA",
        "disclosure_type": "ODA",
        "subject": notice.subject,
        "summary": notice.title,
        "reason": "NEW",
        "related_index": None,
        "is_late": False,
        "attachment_count": 0,
        "has_multilang": False,
        "is_noise": route == "noise",
        "subject_route": route,
        "subject_map_version": TABLE_VERSION,
        "published_at": at,
        "first_seen_at": at,
        "available_at": at,
        "ingest_source": "demo",  # not a KAP row: the schema's value for a notice that did not come from KAP
        "classification": None,
        "run_id": run_id,
        "linked_news_count": 0,
        "note_count": 0,
    }


async def build_context(conn: Any, notice: Notice, deps: SimDeps, run_id: str, now: datetime) -> RunContext:
    """The run's context the way kaptan.agents.feed_run builds a real one, from reads only."""
    d = disclosure_input(notice, run_id, now)
    live = getattr(deps.provider, "name", "") == "live"
    tools = deps.tools
    if live:  # real prices + event study (kaptan.evidence)
        from kaptan.evidence import toolbox_for

        tools = toolbox_for(conn, d, "live", base=deps.tools)
    ctx = RunContext(
        provider=deps.provider,
        tools=tools,
        disclosure=d,
        desk=await desk_for(conn, notice.ticker, live=live, disclosure=d, now=now),
        prompt_manifest_hash=graph_version(),
        decided_after=now,
    )
    ctx = await with_active_limits(conn, ctx)
    ctx = await with_active_rules(conn, ctx)
    if live:  # "benzer geçmiş bildirimler" (kaptan.rag); never fails the run
        from kaptan.rag.agent_context import attach_similar

        ctx = await attach_similar(conn, ctx)
    return ctx


def _step_event(step: Mapping[str, Any], at_ms: int) -> dict[str, Any]:
    return {"type": "step", "at_ms": at_ms, "step": dict(step)}


async def run_steps(
    ctx: RunContext, doc: Mapping[str, Any], texts: list[dict[str, str]], *, clock: Any = time.perf_counter
) -> AsyncIterator[dict[str, Any]]:
    """Stream the graph: one `step` event per finished node (real elapsed ms), then the `result` (Explain).

    A fresh in-memory checkpointer holds the thread for this simulation only; the run is never resumed."""
    graph = compile_graph(checkpointer=InMemorySaver())
    config: Any = {"configurable": {"thread_id": ctx.disclosure.run_id}}
    started = clock()

    def elapsed() -> int:
        return int((clock() - started) * 1000)

    async for chunk in graph.astream({"steps": [], "llm_calls": 0}, config=config, context=ctx, stream_mode="updates"):
        for node, update in chunk.items():
            if node == "__interrupt__":
                waiting = {"node": "approval", "status": "waiting", "latency_ms": None, "tokens_in": 0,
                           "tokens_out": 0, "model_id": None, "prompt_version": None, "cached": False,
                           "parallel_group": None, "note_tr": "Simülasyon: onay sorulmaz, kuyruğa girmez"}  # fmt: skip
                yield _step_event(waiting, elapsed())
                continue
            for step in (update or {}).get("steps", []) if isinstance(update, Mapping) else []:
                yield _step_event(step, elapsed())
    snapshot = await graph.aget_state(config)
    explain = assemble(dict(snapshot.values), ctx, doc, texts)  # type: ignore[arg-type]
    explain["run"]["mode"] = "demo"  # not a paper run: nothing of it was recorded
    yield {"type": "result", "at_ms": elapsed(), "explain": explain}


async def simulate(
    settings: Settings, notice: Notice, deps: SimDeps, now: datetime, *, connect: Any = None
) -> AsyncIterator[dict[str, Any]]:
    """`accepted` → `step`… → `result`, or an `error` event with a sentence for the person (never raises)."""
    from kaptan.db import connect as db_connect

    run_id = new_run_id()
    yield {"type": "accepted", "at_ms": 0, "run_id": run_id, "received_at": iso_ms(now)}
    opener = connect or db_connect
    try:
        conn = await opener(settings.database_url.get_secret_value())
    except Exception:
        log.exception("simulation %s: no database connection", run_id)
        yield {"type": "error", "detail": "Veritabanına bağlanılamadı. KAPtan'ın arka ucu çalışıyor mu?"}
        return
    try:
        await conn.set_read_only(True)  # every transaction of this connection: Postgres refuses a write
        try:
            ctx = await build_context(conn, notice, deps, run_id, now)
        finally:
            await conn.rollback()  # no snapshot held while the models answer (LiveToolbox reads in its own)
        texts = [{"lang": "tr", "body": notice.text}]
        async for event in run_steps(ctx, disclosure_doc(notice, run_id, now), texts):
            yield event
    except Exception:
        log.exception("simulation %s failed", run_id)
        yield {"type": "error", "detail": "Simülasyon yarıda kaldı. Hiçbir şey kaydedilmedi; yeniden deneyebilirsin."}
    finally:
        await conn.close()
