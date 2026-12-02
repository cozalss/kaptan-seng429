"""Geç yakalama without Postgres: the late entry, the lookback, LATE.price_ran, the late sizer and the labels."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal as D  # noqa: N817

import pytest

from kaptan.agents.feed_queue import Waiting, split_waiting
from kaptan.agents.late_window import LATE_LOOKBACK_GONE, LateCatch, in_lookback, lookback_start
from kaptan.prices.calendar import IST
from kaptan.rules import RuleInput, decide
from kaptan.rules.late import LATE_MAX_EDGE_SHARE, late_check
from kaptan.sizing import SizingPlan, Unknown, plan_sizing
from kaptan.sizing.late_entry import close_before, late_entry_plan, late_move
from kaptan.telegram.format import suggestion
from tests.unit.test_sizing_plan import EQUITY, UPPER, inputs, ist


def at(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=IST)  # 2026-12-01 Tue, 02 Wed, 05 Sat


@pytest.mark.parametrize(
    ("t_dec", "entry", "session", "rule"),
    [
        (at(2, 8), "next_open_auction", date(2026, 12, 2), "late_open_auction"),
        (at(2, 9, 56), "intraday_limit", date(2026, 12, 2), "late_continuous"),
        (at(2, 12, 51), "intraday_limit", date(2026, 12, 2), "late_continuous"),
        (at(2, 17, 59), "intraday_limit", date(2026, 12, 2), "late_continuous"),
        (at(2, 18, 0), "next_open_auction", date(2026, 12, 3), "late_next_open"),
        (at(2, 23), "next_open_auction", date(2026, 12, 3), "late_next_open"),
        (at(5, 12), "next_open_auction", date(2026, 12, 7), "late_next_open"),  # Saturday → Monday
    ],
)
def test_late_entry_is_the_next_executable_price(t_dec: datetime, entry: str, session: date, rule: str) -> None:
    plan = late_entry_plan(t_dec)
    assert (plan.entry, plan.session, plan.rule) == (entry, session, rule)


def test_late_continuous_order_waits_for_ten_before_the_open() -> None:
    assert late_entry_plan(at(2, 9, 57)).not_before == at(2, 10)
    assert late_entry_plan(at(2, 12, 51)).not_before == at(2, 12, 51)


def test_late_entry_needs_an_aware_time() -> None:
    with pytest.raises(ValueError, match="aware"):
        late_entry_plan(datetime(2026, 12, 2, 12))


def test_close_before_is_the_last_close_the_notice_could_see() -> None:
    assert close_before(at(2, 8, 57)) == date(2026, 12, 1)  # pre-open: yesterday's close
    assert close_before(at(2, 12)) == date(2026, 12, 1)  # in session: yesterday's close
    assert close_before(at(2, 18, 20)) == date(2026, 12, 2)  # after 18:10: today's close
    assert close_before(at(5, 12)) == date(2026, 12, 4)  # weekend: Friday


def test_late_move() -> None:
    assert late_move(D(100), D(103)) == D("0.03")
    assert late_move(None, D(103)) is None and late_move(D(0), D(1)) is None and late_move(D(1), None) is None


def test_lookback_reaches_back_to_the_previous_session_only() -> None:
    assert lookback_start(at(2, 12, 51)) == at(1, 0)
    assert lookback_start(at(5, 12)) == at(4, 0)  # Saturday: Friday
    assert in_lookback(at(1, 9, 3), at(2, 12, 51))
    assert not in_lookback(at(1, 9, 3) - timedelta(days=1), at(2, 12, 51))  # Monday: too old
    assert not in_lookback(at(3, 9), at(2, 12, 51))  # the future


def test_label_names_both_times_and_never_money() -> None:
    same = LateCatch(at(2, 8, 57), at(2, 12, 51), at(2, 12, 52))
    assert same.label_tr() == "Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)"
    other = LateCatch(at(1, 9, 3), at(2, 12, 51), at(2, 12, 52))
    assert other.label_tr() == "Geç yakalandı (bildirim 01.12 09:03, KAPtan 12:51'de gördü)"


def test_telegram_suggestion_carries_the_late_line_without_amounts() -> None:
    text = suggestion("SAHOL", "buy", "Pay alımı", late="Geç yakalandı (bildirim 08:58, KAPtan 12:51'de gördü)")
    assert "<i>Geç yakalandı (bildirim 08:58, KAPtan 12:51'de gördü)</i>" in text
    assert "TL" not in text and suggestion("SAHOL", "buy", "Pay alımı").count("Geç") == 0


def test_price_ran_blocks_at_half_the_edge() -> None:
    assert D("0.5") == LATE_MAX_EDGE_SHARE
    ok = late_check(0.0084, 170)  # 0,84 % < half of 1,70 %
    ran = late_check(0.0085, 170)
    assert ok.passed and not ran.passed
    assert ran.observed == "+%0,9" and ran.threshold == "< +%0,9"
    assert ran.detail_tr.startswith("Fiyat çoktan kaçtı: +%0,9")
    assert late_check(-0.05, 170).passed  # a fall never blocks


def e1_input(**kw: object) -> RuleInput:
    base: dict[str, object] = {
        "event_type": "E1",
        "ticker": "TSTAA",
        "agent_status": (("classifier", "ok"), ("reader", "ok"), ("materiality", "ok")),
        "classifier_confidence": 0.9,
        "reader_confidence": 0.9,
        "materiality_confidence": 0.9,
        "e1_nature": "execution",
        "buyback_10d_capital_pct": 0.01,
        "buyback_10d_notice_count": 1,
        "buyback_sale_within_20d": False,
        "leakage_5d": 0.0,
        "expected_edge_bps": 170.0,
        "est_cost_bps": 52.0,
        "evidence_n": 30,
        "evidence_card_id": "card-1",
    }
    return RuleInput(**(base | kw))  # type: ignore[arg-type]


def test_engine_no_trade_when_the_price_ran_and_unchanged_on_time() -> None:
    on_time = decide(e1_input())
    late_ok = decide(e1_input(late_move=0.002))
    ran = decide(e1_input(late_move=0.05))
    assert on_time.outcome == "PROPOSE" and all(c.rule != "LATE.price_ran" for c in on_time.trace)
    assert late_ok.outcome == "PROPOSE" and "LATE.price_ran" in late_ok.rules_fired
    assert ran.outcome == "NO_TRADE" and "LATE_PRICE_RAN" in ran.reason_codes
    assert ran.trace[-1].detail_tr.startswith("Fiyat çoktan kaçtı: +%5")


def test_engine_late_move_never_rescues_a_failed_edge() -> None:
    out = decide(e1_input(late_move=0.0, expected_edge_bps=60.0))
    assert out.outcome == "NO_TRADE" and "EDGE_BELOW_COST" in out.reason_codes
    assert all(c.rule != "LATE.price_ran" for c in out.trace)


def test_late_sizer_takes_the_next_price_and_reports_the_move() -> None:
    x = inputs("E2", ist("2026-12-02", 8, 57), ist("2026-12-02", 12, 51), ref_price=D("103.00"))
    assert plan_sizing(x, equity_try=EQUITY, upper_limit=UPPER) == Unknown("missed")  # on time: unchanged
    late = plan_sizing(
        inputs("E2", ist("2026-12-02", 8, 57), ist("2026-12-02", 12, 51), ref_price=D("103.00"), late=True,
               pub_close=D("100.00")),
        equity_try=EQUITY,
        upper_limit=D("120.00"),
    )  # fmt: skip
    assert isinstance(late, SizingPlan)
    assert (late.entry.entry, late.entry.rule) == ("intraday_limit", "late_continuous")
    assert late.late_move == D("0.03") and late.tool_doc()["late_move"] == 0.03
    assert late.ref_price == D("103.00")


def test_late_sizer_without_a_close_before_the_notice_holds() -> None:
    x = inputs("E2", ist("2026-12-02", 8, 57), ist("2026-12-02", 12, 51), late=True, pub_close=None)
    assert plan_sizing(x, equity_try=EQUITY, upper_limit=UPPER) == Unknown("late_no_ref")


def test_on_time_tool_doc_has_no_late_key() -> None:
    p = plan_sizing(inputs("E1", ist("2026-10-14", 19), ist("2026-10-14", 19, 1)), equity_try=EQUITY, upper_limit=UPPER)
    assert isinstance(p, SizingPlan) and "late_move" not in p.tool_doc()


def waiting(index: int, published: datetime, *, late: bool) -> Waiting:
    return Waiting(index, "deferred", "late_catch" if late else "hourly_cap", "E2", published, False, True, late)


def test_sweep_keeps_a_late_row_inside_the_lookback_and_ends_it_after() -> None:
    late_row = waiting(1, at(2, 8, 57), late=True)
    on_time = waiting(2, at(2, 8, 57), late=False)
    closed, runnable = split_waiting([late_row, on_time], at(2, 12, 52))
    assert [r.index for r in runnable] == [1] and [(r.index, why) for r, why in closed] == [(2, "hourly_cap")]
    closed, runnable = split_waiting([late_row], at(4, 0, 1))  # Friday: Wednesday is two sessions back
    assert runnable == () and closed[0][1] == LATE_LOOKBACK_GONE


class _BrokenPool:
    def connection(self) -> object:
        raise OSError("database gone")


async def test_a_failing_catch_up_never_stops_the_worker() -> None:
    from kaptan.agents.feed import AgentFeed

    async def runner(*_a: object) -> object:
        raise AssertionError("no run")

    feed = AgentFeed(_BrokenPool(), None, runner)  # type: ignore[arg-type]
    assert await feed.catch_up() == ()


def test_card_sends_late_tr_only_when_late() -> None:
    import json
    from pathlib import Path

    from kaptan.domain.schemas import ApprovalCard

    raw = json.loads(Path("tests/fixtures/demo/expected/approvals_all.json").read_text(encoding="utf-8"))[0]
    assert "late_tr" not in ApprovalCard.model_validate(raw).model_dump(mode="json")
    label = "Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)"
    late = ApprovalCard.model_validate({**raw, "late_tr": label}).model_dump(mode="json")
    assert late["late_tr"] == label


def test_the_late_trace_row_is_a_valid_rule_trace_entry() -> None:
    from kaptan.domain.schemas.rules import RuleTraceEntry
    from kaptan.rules.engine import trace_row

    row = trace_row(late_check(0.05, 170))
    assert RuleTraceEntry.model_validate(row).rule == "LATE.price_ran"


def test_late_runs_skip_only_the_kap_lag_part_of_r11() -> None:
    from kaptan.agents.context import DeskState
    from kaptan.agents.nodes.decide import live_gate_fields

    desk = DeskState(True, D(10), D(1), 0.5, D(1000), live=True, kap_delay_s=14_000.0, restrictions_age_h=2.0)
    p = {"entry": "intraday_limit"}
    assert live_gate_fields(p, desk)["kap_delay_s"] == 14_000.0  # on time: unchanged
    late = live_gate_fields(p, desk, late=True)
    assert late["kap_delay_s"] == 0.0 and late["restrictions_age_h"] == 2.0
