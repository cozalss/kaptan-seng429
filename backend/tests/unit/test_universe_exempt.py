"""E1 (buyback) and E2 (insider open-market buy) are not vetoed by R03 (06 R03, 2026-12-01 decision).

Every other rule stays: R04 measures, R13 blocklist, R06 edge ≥ 2 × cost, R07 ADV cap. E3/E4 outside the
universe are still vetoed, at the pre-gate and at the risk gate.
"""

from __future__ import annotations

from dataclasses import replace
from decimal import Decimal

import pytest

from kaptan.agents.context import Restriction
from kaptan.agents.nodes.screen import EXEMPT_PASS_REASONS, PASS_REASONS, _veto_reasons, pass_reasons
from kaptan.risk.gate import GateContext, GateOrder, evaluate, evaluate_at_send
from kaptan.risk.universe_exempt import EXEMPT_NOTE, UNIVERSE_EXEMPT_EVENTS, universe_exempt

IDS = tuple(f"evt:{i}" for i in range(23))
ORDER = GateOrder(
    ticker="DISI",
    event_type="E2",
    qty=5000,
    limit_price=Decimal("10"),
    stop_pct=Decimal("0.05"),
    reader_amount=Decimal(1_000_000),
    regex_amounts=(Decimal(1_000_000),),
    evidence_ids=IDS,
    n_precedents=len(IDS),
    retrieved_ids=(*IDS, "evt:extra"),
    expected_edge_bps=Decimal(70),
    est_cost_bps=Decimal(33),
)
OUTSIDE = GateContext(
    equity_try=Decimal(1_000_000),
    last_price=Decimal(10),
    adv20_try=Decimal(3_000_000),
    cash_free_try=Decimal(1_000_000),
    upper_limit=Decimal("11"),
    in_universe=False,
)


def _r03(event: str, ctx: GateContext = OUTSIDE) -> str:
    verdict = evaluate(replace(ORDER, event_type=event), ctx)
    return next(r for r in verdict.results if r.rule_code == "R03").outcome


def test_only_e1_and_e2_are_exempt() -> None:
    assert frozenset({"E1", "E2"}) == UNIVERSE_EXEMPT_EVENTS
    assert universe_exempt("E1") and universe_exempt("E2")
    assert not any(universe_exempt(e) for e in ("E3", "E4", "llm", None, ""))


@pytest.mark.parametrize("route", ["E1", "E2"])
def test_pre_gate_lets_an_exempt_event_outside_the_universe_through(route: str) -> None:
    assert _veto_reasons((), False, False, route) is None


@pytest.mark.parametrize("route", ["E3", "E4", "llm", None])
def test_pre_gate_still_vetoes_other_events_outside_the_universe(route: str | None) -> None:
    reasons = _veto_reasons((), False, False, route)
    assert reasons is not None and reasons[0].startswith("R03_UNIVERSE")


def test_pre_gate_still_vetoes_an_exempt_event_on_a_hard_restriction() -> None:
    reasons = _veto_reasons((Restriction("spk_tedbir", "2026/80"),), False, False, "E2")
    assert reasons is not None and reasons[0].startswith("R04_RESTRICTED")


def test_pre_gate_still_vetoes_an_exempt_event_on_the_blocklist() -> None:
    reasons = _veto_reasons((Restriction("team_insider", None),), False, False, "E1")
    assert reasons is not None and reasons[0].startswith("R13")


def test_the_pre_gate_line_says_why_the_universe_rule_was_skipped() -> None:
    assert pass_reasons(in_universe=False, watched=False, route="E2") == EXEMPT_PASS_REASONS
    assert any(EXEMPT_NOTE in line for line in EXEMPT_PASS_REASONS)
    assert pass_reasons(in_universe=True, watched=False, route="E2") == PASS_REASONS


@pytest.mark.parametrize("event", ["E1", "E2"])
def test_the_gate_passes_r03_for_an_exempt_event_and_says_why(event: str) -> None:
    verdict = evaluate(replace(ORDER, event_type=event), OUTSIDE)
    r03 = next(r for r in verdict.results if r.rule_code == "R03")
    assert r03.outcome == "pass"
    assert EXEMPT_NOTE in r03.detail_tr


@pytest.mark.parametrize("event", ["E3", "E4"])
def test_the_gate_still_rejects_other_events_outside_the_universe(event: str) -> None:
    assert _r03(event) == "reject"
    assert evaluate(replace(ORDER, event_type=event), OUTSIDE).verdict == "reject"


def test_the_cost_edge_check_still_applies_to_an_exempt_event() -> None:
    verdict = evaluate(replace(ORDER, expected_edge_bps=Decimal(40)), OUTSIDE)
    assert verdict.verdict == "reject"
    assert next(r for r in verdict.results if r.rule_code == "R06").outcome == "reject"


def test_the_size_of_an_exempt_thin_stock_is_capped_by_its_turnover() -> None:
    verdict = evaluate(ORDER, OUTSIDE)
    assert verdict.approved and verdict.final_qty == 3000  # 1 % of 3.000.000 TL at 10 TL


def test_an_exempt_event_without_a_known_turnover_is_refused_not_guessed() -> None:
    verdict = evaluate(ORDER, replace(OUTSIDE, adv20_try=Decimal(0)))
    assert not verdict.approved


def test_at_send_r03_follows_the_same_exemption() -> None:
    assert evaluate_at_send(ORDER, OUTSIDE).outcome == "pass"
    assert evaluate_at_send(replace(ORDER, event_type="E3"), OUTSIDE).outcome == "reject"


def test_the_card_says_why_an_exempt_stock_outside_the_list_was_analysed() -> None:
    from types import SimpleNamespace

    from kaptan.agents.nodes.decide import outside_list_note
    from kaptan.risk.universe_exempt import EXEMPT_OUTSIDE_NOTE
    from kaptan.risk.watch import OUTSIDE_LIST_NOTE

    def ctx(in_universe: bool, watched: bool) -> object:
        return SimpleNamespace(desk=SimpleNamespace(in_universe=in_universe, watched=watched))

    assert outside_list_note(ctx(False, False), "E2") == EXEMPT_OUTSIDE_NOTE  # type: ignore[arg-type]
    assert outside_list_note(ctx(False, True), "E2") == OUTSIDE_LIST_NOTE  # type: ignore[arg-type]
    assert outside_list_note(ctx(True, False), "E1") is None  # type: ignore[arg-type]
    assert "listesinin dışında" in EXEMPT_OUTSIDE_NOTE
