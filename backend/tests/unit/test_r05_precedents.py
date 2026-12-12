"""R05 counts precedents in code (06 §R05, kullanıcı kararı 2026-12-12).

n is the evidence card's code-computed precedent count (`available_at <= as_of`), never the number of
IDs the evidence agent chose to cite. Citing none is allowed; any cited ID must be a retrieved one.
"""

from __future__ import annotations

from dataclasses import replace
from decimal import Decimal

import pytest

from kaptan.risk.gate import GateContext, GateLimits, GateOrder, r05

ORDER = GateOrder(
    ticker="ORNEK",
    event_type="E2",
    qty=100,
    limit_price=Decimal(10),
    stop_pct=Decimal("0.08"),
    retrieved_ids=("a", "b", "c"),
)
CTX = GateContext(equity_try=Decimal(1_000_000), last_price=Decimal(10), adv20_try=Decimal(1), cash_free_try=Decimal(1))


@pytest.mark.parametrize(
    ("cited", "before", "n", "outcome"),
    [
        (("a", "b"), True, 12, "pass"),  # 06 R05 case 1: two cited, n = 12
        ((), True, 12, "pass"),  # nothing cited: n is the code's count (kullanıcı kararı 2026-12-12)
        ((), True, 4, "reject"),  # nothing cited and too few precedents
        (("a", "z"), True, 12, "reject"),  # case 3: a made-up ID
        (("a",), False, 12, "reject"),  # case 4: evidence from the future
        (("a",), True, 3, "reject"),  # case 5: n < 5
        (("a", "b", "c"), True, 4, "reject"),  # cited IDs never stand in for n
        (("c",), True, 5, "pass"),  # one cited ID and n = 5 are enough
    ],
)
def test_r05_uses_the_code_computed_precedent_count(cited: tuple[str, ...], before: bool, n: int, outcome: str) -> None:
    order = replace(ORDER, evidence_ids=cited, evidence_before_decision=before, n_precedents=n)
    assert r05(order, CTX, GateLimits(), "pre_trade").outcome == outcome


def test_r05_rejects_without_a_precedent_count() -> None:
    order = replace(ORDER, evidence_ids=("a", "b", "c", "a", "b"))  # five cited IDs, no card count
    result = r05(order, CTX, GateLimits(), "pre_trade")
    assert result.outcome == "reject"
    assert "n = 0" in result.detail_tr
