"""kaptan.simulation without Postgres: the real graph streamed step by step, and nothing that could write."""

from __future__ import annotations

import ast
from collections.abc import Iterator
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from kaptan.domain.schemas.disclosure import DisclosureListItem
from kaptan.domain.schemas.run import Explain
from kaptan.simulation import run as sim
from tests.harness.replay import ReplayToolbox
from tests.unit.agent_fixtures import context_for, disclosure_doc, fixture_run, texts

SRC = Path(sim.__file__).resolve().parents[1]
NOW = datetime(2026, 12, 14, 9, 30, tzinfo=UTC)
NOTICE = sim.Notice(
    "ASELS", "ASELSAN", "Yeni İş İlişkisi", "Yeni sözleşme", "Şirketimiz ile ... arasında sözleşme imzalanmıştır."
)


async def _events(ctx: Any, run_id: str) -> list[dict[str, Any]]:
    return [e async for e in sim.run_steps(ctx, disclosure_doc(run_id), texts(run_id), clock=_ticks())]


def _ticks() -> Any:
    it: Iterator[float] = iter(float(i) / 10 for i in range(10_000))
    return lambda: next(it)


async def test_e3_streams_every_node_then_stops_at_the_approval_without_a_card_on_record() -> None:
    run_id = "run-demo-e3-ornek"
    events = await _events(context_for(run_id), run_id)
    steps = [e["step"] for e in events if e["type"] == "step"]
    nodes = [s["node"] for s in steps]
    assert nodes[:4] == ["route", "pre_gate", "guard", "classifier"]
    assert {"reader", "materiality", "evidence"} <= set(nodes)
    assert nodes[-1] == "approval" and steps[-1]["status"] == "waiting"
    assert "execute" not in nodes  # never resumed: no order path
    result = events[-1]
    assert result["type"] == "result"
    explain = result["explain"]
    Explain.model_validate(explain)
    assert explain["run"]["outcome"] == "PROPOSE" and explain["run"]["mode"] == "demo"
    assert explain["approval"] is not None  # shown in the response only


async def test_at_ms_is_the_measured_clock_and_never_goes_back() -> None:
    run_id = "run-demo-e3-ornek"
    events = await _events(context_for(run_id), run_id)
    times = [e["at_ms"] for e in events]
    assert times == sorted(times) and times[0] > 0


async def test_a_hidden_instruction_is_quarantined_and_the_analysts_never_run() -> None:
    run_id = "run-demo-redteam-dmogd"
    events = await _events(context_for(run_id), run_id)
    nodes = [e["step"]["node"] for e in events if e["type"] == "step"]
    assert "guard" in nodes and "reader" not in nodes
    assert events[-1]["explain"]["run"]["outcome"] == "QUARANTINED"


async def test_a_vetoed_stock_never_reaches_a_model() -> None:
    run_id = "run-demo-e3-ornek"
    events = await _events(context_for(run_id, in_universe=False), run_id)
    nodes = [e["step"]["node"] for e in events if e["type"] == "step"]
    assert nodes == ["route", "pre_gate", "record"]
    assert events[-1]["explain"]["run"]["llm_calls"] == 0


def test_the_disclosure_document_is_a_valid_list_item_with_an_index_no_kap_notice_has() -> None:
    doc = sim.disclosure_doc(NOTICE, "sim-abc", NOW)
    item = DisclosureListItem.model_validate(doc)
    assert item.disclosure_index == sim.SIM_INDEX and item.subject_route == "E3"
    assert sim.new_run_id().startswith("sim-")


def test_only_subjects_the_real_feed_hands_to_the_agents_are_offered() -> None:
    routes = {o["route"] for o in sim.subject_options()}
    assert routes <= {"E1", "E2", "E3", "E4", "llm"}
    assert len(sim.subject_options()) == len(sim.SUBJECTS)


WRITERS = {"persist_live", "append", "publish", "announce", "record_prediction", "sync_usage", "upsert_proposal",
           "add_usage", "write_run_rows", "settle_waiting", "expire_card", "open_saver", "current_saver"}  # fmt: skip


@pytest.mark.parametrize("path", [SRC / "simulation" / "run.py", SRC / "api" / "routers" / "simulation.py"])
def test_the_simulation_code_never_names_a_writer(path: Path) -> None:
    names: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.ImportFrom):
            names.update(a.name for a in node.names)
        elif isinstance(node, ast.Name):
            names.add(node.id)
        elif isinstance(node, ast.Attribute):
            names.add(node.attr)
    assert not names & WRITERS


class FakeConn:
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def set_read_only(self, value: bool) -> None:
        self.calls.append(f"read_only={value}")

    async def rollback(self) -> None:
        self.calls.append("rollback")

    async def close(self) -> None:
        self.calls.append("close")


class FakeSettings:
    class _Url:
        def get_secret_value(self) -> str:
            return "postgresql://sim"

    database_url = _Url()


async def test_simulate_reads_on_a_read_only_connection_and_always_closes_it(monkeypatch: pytest.MonkeyPatch) -> None:
    conn = FakeConn()
    seen: dict[str, Any] = {}

    async def opener(dsn: str) -> FakeConn:
        return conn

    async def build(c: Any, notice: Any, deps: Any, run_id: str, now: datetime) -> Any:
        seen["first_call"] = conn.calls[0]
        return replace(context_for("run-demo-e3-ornek"), disclosure=sim.disclosure_input(notice, run_id, now))

    monkeypatch.setattr(sim, "build_context", build)
    deps = sim.SimDeps(provider=context_for("run-demo-e3-ornek").provider, tools=ReplayToolbox())
    e3 = fixture_run("run-demo-e3-ornek")["explain"]
    notice = sim.Notice(e3["run"]["ticker"], e3["run"]["company_name"], e3["disclosure"]["subject"], "Başlık",
                        next(t["body"] for t in e3["texts"] if t["lang"] == "tr"))  # fmt: skip
    events = [e async for e in sim.simulate(FakeSettings(), notice, deps, NOW, connect=opener)]  # type: ignore[arg-type]
    assert seen["first_call"] == "read_only=True"
    assert conn.calls[-1] == "close"
    assert events[0]["type"] == "accepted" and events[0]["run_id"].startswith("sim-")
    assert events[-1]["type"] == "result"
    assert events[-1]["explain"]["run"]["run_id"] == events[0]["run_id"]


async def test_a_failure_is_a_sentence_and_the_connection_is_still_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    conn = FakeConn()

    async def opener(dsn: str) -> FakeConn:
        return conn

    async def broken(*args: Any) -> Any:
        raise RuntimeError("boom")

    monkeypatch.setattr(sim, "build_context", broken)
    deps = sim.SimDeps(provider=context_for("run-demo-e3-ornek").provider, tools=ReplayToolbox())
    events = [e async for e in sim.simulate(FakeSettings(), NOTICE, deps, NOW, connect=opener)]  # type: ignore[arg-type]
    assert [e["type"] for e in events] == ["accepted", "error"]
    assert "Hiçbir şey kaydedilmedi" in events[-1]["detail"] and "boom" not in events[-1]["detail"]
    assert conn.calls[-1] == "close"


async def test_no_database_is_an_error_event_not_a_crash() -> None:
    async def opener(dsn: str) -> Any:
        raise OSError("down")

    deps = sim.SimDeps(provider=context_for("run-demo-e3-ornek").provider, tools=ReplayToolbox())
    events = [e async for e in sim.simulate(FakeSettings(), NOTICE, deps, NOW, connect=opener)]  # type: ignore[arg-type]
    assert [e["type"] for e in events] == ["accepted", "error"]


def test_readiness_is_ready_only_with_a_model_and_an_eligible_universe() -> None:
    from datetime import date

    from kaptan.simulation.readiness import summarize

    empty = summarize({}, model=True)
    assert empty == {
        "model": True, "universe_day": None, "eligible": 0, "warming_up": False,
        "past_disclosures": 0, "event_returns": 0, "ready": False,
    }  # fmt: skip
    row = {"universe_day": date(2026, 12, 14), "eligible": 23, "warming_up": False, "past_disclosures": 900}
    assert summarize(row, model=True)["ready"] is True
    assert summarize(row, model=True)["universe_day"] == "2026-12-14"
    assert summarize(row, model=False)["ready"] is False
