"""The holdout's frozen CAR method (06 §12.3, rules-v1.1-prereg) and how the run names its preregistration.

The method was chosen on pre-2025 placebos only (docs/proje/E5-kesif.md). These tests pin it: the constant, the hash
the documents cite, the placebo property it was chosen for, and that the evaluator really uses it.
"""

from __future__ import annotations

import hashlib
import inspect
from datetime import date, datetime
from pathlib import Path

import pytest

from kaptan.evalreports import holdout
from kaptan.evalreports.holdout import (
    CAR_MODEL,
    METHOD_SPEC,
    METHOD_SPEC_SHA256,
    PREREG_TAG,
    resolve_prereg,
)
from kaptan.evidence.holdout import HOLDOUT_START
from kaptan.evidence.study import (
    MARKET_ADJUSTED,
    MarketModel,
    PastEvent,
    Precomputed,
    for_car_model,
    study,
)
from kaptan.prices.calendar import IST
from tests.unit.test_evidence_study import at, build, walk

DOCS = Path(__file__).resolve().parents[3] / "docs" / "proje"
SHA = "a" * 40


# ── the frozen constant ──────────────────────────────────────────────────────────────────────────
def test_the_method_is_beta_only_and_its_text_matches_the_frozen_hash() -> None:
    assert CAR_MODEL == "beta_only"
    assert hashlib.sha256(METHOD_SPEC.encode()).hexdigest() == METHOD_SPEC_SHA256
    assert PREREG_TAG == "rules-v1.1-prereg"


@pytest.mark.parametrize("doc", ["06-strateji-ve-kurallar.md", "E5-kesif.md"])
def test_the_documents_cite_the_same_hash(doc: str) -> None:
    path = DOCS / doc
    if not path.exists():  # the backend image carries no docs/
        pytest.skip(f"{path} is not in this checkout")
    assert METHOD_SPEC_SHA256 in path.read_text(encoding="utf-8")


def test_the_evaluator_studies_with_the_frozen_method() -> None:
    assert "car_model=CAR_MODEL" in inspect.getsource(holdout._study_type)


# ── the placebo property it was chosen for ───────────────────────────────────────────────────────
DAYS = walk(date(2023, 1, 2), 320)
DRIFT = 0.003  # a strong rise in the estimation window only (2023's nominal TL drift, exaggerated)


def _placebo_world() -> tuple[dict[date, object], dict[date, object], PastEvent]:
    """A stock that rose on its own before the event and moves only with the market afterwards: nothing happened."""
    t_pub = DAYS[280]
    bench = [0.0] + [0.002 * (1 if i % 2 else -1) for i in range(1, len(DAYS))]
    stock = [0.0] + [b + (DRIFT if i <= 250 else 0.0) for i, b in enumerate(bench) if i]
    ev = PastEvent("evt:placebo", "PLCB", "PLCB A.Ş.", "placebo", at(t_pub, 8), at(t_pub, 8))
    return build(DAYS, stock), build(DAYS, bench), ev


def _car(car_model: str) -> float:
    stock, bench, ev = _placebo_world()
    res = study([ev], {"PLCB": stock}, bench, at(DAYS[-1], 20), [20], car_model=car_model)  # type: ignore[arg-type]
    assert res.n == 1
    return res.results[0].cars[20]


def test_a_non_event_scores_zero_with_beta_only_where_alpha_invents_a_loss() -> None:
    assert _car("beta_only") == pytest.approx(0.0, abs=1e-9)
    assert _car("market_model") == pytest.approx(-20 * DRIFT, rel=0.05)  # the bias the placebo found


def test_beta_only_keeps_beta_and_drops_alpha() -> None:
    fitted = MarketModel(0.0015, 1.2, 200, "market_model")
    assert for_car_model(fitted, "beta_only") == MarketModel(0.0, 1.2, 200, "market_model")
    assert for_car_model(fitted, "market_model") == fitted
    assert for_car_model(MARKET_ADJUSTED, "beta_only") == MARKET_ADJUSTED


def test_materialised_market_model_cars_are_never_mixed_into_another_method() -> None:
    _, bench, ev = _placebo_world()
    pre = {ev.ref_id: Precomputed(DAYS[281], {20: 0.0}, MARKET_ADJUSTED)}
    with pytest.raises(ValueError, match="materialised"):
        study([ev], {}, bench, at(DAYS[-1], 20), [20], precomputed=pre, car_model="beta_only")


def test_the_seal_still_starts_where_the_method_was_not_chosen() -> None:
    assert datetime(2025, 1, 1, tzinfo=IST) == HOLDOUT_START  # the placebo used only data before this instant


# ── the preregistration reference ────────────────────────────────────────────────────────────────
def test_with_git_the_tag_commit_and_head_are_recorded() -> None:
    assert resolve_prereg(SHA, "b" * 40, None) == (f"{PREREG_TAG}@{SHA}", "b" * 40)


def test_without_git_the_operator_names_the_tag_and_its_commit() -> None:
    assert resolve_prereg(None, None, f"{PREREG_TAG}@{SHA}") == (f"{PREREG_TAG}@{SHA}", SHA)


def test_no_tag_and_no_reference_is_left_to_the_caller_to_refuse() -> None:
    assert resolve_prereg(None, "c" * 40, None) == (None, "c" * 40)


@pytest.mark.parametrize(
    "given", ["rules-v1.0-prereg@" + SHA, f"{PREREG_TAG}@abc", f"{PREREG_TAG}", f"{PREREG_TAG}@{SHA.upper()}"]
)
def test_a_malformed_or_old_reference_is_refused(given: str) -> None:
    assert isinstance(resolve_prereg(None, None, given), str)


def test_a_reference_that_disagrees_with_the_tag_is_refused() -> None:
    assert isinstance(resolve_prereg("d" * 40, None, f"{PREREG_TAG}@{SHA}"), str)
