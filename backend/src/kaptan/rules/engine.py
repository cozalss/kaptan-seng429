"""The rule engine (05 §5.1, 06 §3–§8): a pure function from features to PROPOSE / NO_TRADE / HOLD.

Consumption order (05 §5.1, first match wins for HOLD): agent failed → abstain → low confidence →
unsupported skeptic veto. Then the event's trigger rules (stop at the first failure), the leakage
filter (E1/E2 halve, E3/E4 skip), edge ≥ 2 × cost and n ≥ 5 similar events. No I/O, no clock.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Final, Literal

from kaptan.rules.events import EVENT_RULES, Check, RuleInput
from kaptan.rules.format import accusative, fmt_dec, fmt_pct, fmt_ratio_x, fmt_signed_pct
from kaptan.rules.late import CODE as LATE_CODE
from kaptan.rules.late import late_check
from kaptan.rules.params import DEFAULT_PARAMS, RuleParams

Outcome = Literal["PROPOSE", "NO_TRADE", "HOLD"]
_EVENT_PREFIX: Final = re.compile(r"^E[1-4]_")

REASON_ORDER: Final = (
    "HOLD_AGENT_FAILED",
    "HOLD_AGENT_ABSTAIN",
    "HOLD_LOW_CONFIDENCE",
    "HOLD_UNSUPPORTED_VETO",
    "SKEPTIC_VETO",
    "AVOID_LIST",
    "NO_EVIDENCE",
    "INJECTION_REVIEW",
    "E_RULE_NOT_MET",
    "EDGE_BELOW_COST",
    "LATE_PRICE_RAN",
    "EDGE_UNKNOWN",
    "LEAKAGE_HALF",
    "LEAKAGE_SKIP",
    "E_RULE_MET",
)
AGENT_TR: Final = {"classifier": "Sınıflandırıcı", "reader": "Okuyucu", "materiality": "Önemlilik", "evidence": "Kanıt"}
#: Why the live sizer could not price edge/cost (`kaptan.sizing.plan.Unknown.reason`) → (reason code, trace line).
EDGE_UNKNOWN_TR: Final = {
    "no_evidence": ("NO_EVIDENCE", "Kazanç tahmini yapılamadı: fiyatı ölçülebilen benzer geçmiş olay yok."),
    "missed": ("EDGE_UNKNOWN", "Bu haber için alım zamanı geçti: plan kurulamadı."),
    "late_no_ref": (
        "EDGE_UNKNOWN",
        "Geç yakalandı, ama bildirimden önceki kapanış fiyatı yok: fiyatın ne kadar kaçtığı ölçülemedi.",
    ),
    "no_price": ("EDGE_UNKNOWN", "Kazanç tahmini yapılamadı: güncel fiyat yok."),
    "no_atr": ("EDGE_UNKNOWN", "Kazanç tahmini yapılamadı: yeterli günlük fiyat geçmişi yok."),
    "no_volatility": ("EDGE_UNKNOWN", "Kazanç tahmini yapılamadı: yeterli günlük fiyat geçmişi yok."),
    "no_spread": ("EDGE_UNKNOWN", "Masraf hesaplanamadı: yeterli günlük fiyat geçmişi yok."),
    "no_adv": ("EDGE_UNKNOWN", "Masraf hesaplanamadı: işlem hacmi ya da para bilgisi yok."),
    "too_small": ("EDGE_UNKNOWN", "Alım tutarı bir paya bile yetmiyor."),
}
EDGE_UNKNOWN_OTHER: Final = ("EDGE_UNKNOWN", "Kazanç ve masraf hesaplanamadı.")


@dataclass(frozen=True, slots=True)
class RuleResult:
    outcome: Outcome
    reason_codes: tuple[str, ...]
    trace: tuple[Check, ...]
    rules_hash: str
    leakage_multiplier: Decimal = Decimal(1)
    escalate: bool = False

    @property
    def rules_fired(self) -> tuple[str, ...]:
        return tuple(c.rule for c in self.trace if c.passed)

    def as_document(self) -> dict[str, object]:
        """The panel's RuleDecision shape."""
        return {
            "outcome": self.outcome,
            "reason_codes": list(self.reason_codes),
            "rules_fired": list(self.rules_fired),
            "rules_hash": self.rules_hash,
            "trace": [trace_row(c) for c in self.trace],
        }


def trace_row(c: Check) -> dict[str, object]:
    return {
        "rule": c.rule,
        "passed": c.passed,
        "observed": c.observed,
        "threshold": c.threshold,
        "detail_tr": c.detail_tr,
    }


def _sort_codes(codes: list[str]) -> tuple[str, ...]:
    def key(code: str) -> int:
        generic = _EVENT_PREFIX.sub("E_", code)
        return REASON_ORDER.index(generic) if generic in REASON_ORDER else len(REASON_ORDER)

    return tuple(dict.fromkeys(sorted(codes, key=key)))


def _who(agents: list[str]) -> str:
    return ", ".join(AGENT_TR.get(a, a) for a in agents)


def _abstain_detail(x: RuleInput, agents: list[str]) -> str:
    reasons = dict(x.abstain_details)
    said = [f"{AGENT_TR.get(a, a)}: {reasons[a].strip().rstrip('.')}" for a in agents if reasons.get(a, "").strip()]
    if not said:
        return f"{_who(agents)} çekimser kaldı: HOLD."
    return f"{_who(agents)} çekimser kaldı ({'; '.join(said)}): HOLD."


def _hold_check(x: RuleInput, p: RuleParams) -> tuple[str, Check] | None:
    statuses = dict(x.agent_status)
    failed = [k for k, s in statuses.items() if s == "failed"]
    if failed:
        detail = f"{_who(failed)} çalışmadı (modelden geçerli bir yanıt alınamadı): HOLD."
        return "HOLD_AGENT_FAILED", Check("HOLD.agent_failed", False, ", ".join(failed), "tüm ajanlar ok", detail)
    abstained = [k for k, s in statuses.items() if s == "abstain"]
    if abstained:
        detail = _abstain_detail(x, abstained)
        return "HOLD_AGENT_ABSTAIN", Check("HOLD.agent_abstain", False, ", ".join(abstained), "tüm ajanlar ok", detail)
    floors = (
        (x.classifier_confidence, p.min_classifier_confidence, "Sınıflandırıcı"),
        (x.reader_confidence, p.min_reader_confidence, "Okuyucu"),
        (x.materiality_confidence, p.min_materiality_confidence, "Önemlilik"),
    )
    for value, floor, who in floors:
        if value is not None and value < floor:
            check = Check(
                "HOLD.low_confidence",
                False,
                fmt_dec(value, 2),
                f"≥ {fmt_dec(floor, 2)}",
                f"{who} güveni eşik altında: HOLD.",
            )
            return "HOLD_LOW_CONFIDENCE", check
    unsupported = not x.skeptic_veto_supported or (
        x.skeptic_confidence is not None and x.skeptic_confidence < p.min_skeptic_veto_confidence
    )
    if x.skeptic_ran and x.skeptic_veto and unsupported:
        check = Check(
            "HOLD.unsupported_veto", False, "veto", "destekli veto", "Şüphecinin vetosu desteklenmiyor: HOLD."
        )
        return "HOLD_UNSUPPORTED_VETO", check
    return None


def _common_checks(x: RuleInput, p: RuleParams) -> tuple[list[Check], list[str], Decimal]:
    """Leakage, edge/cost and evidence count (the rows every proposal shares)."""
    checks: list[Check] = []
    codes: list[str] = []
    m_leak = Decimal(1)
    if x.leakage_5d is None:  # no prices: unknown is never 0 %, and never a "no" on a guess: half size
        detail = "Son 5 borsa gününün fiyatı yok; önceden fiyatlanma ölçülemedi: boyut yarıya."
        checks.append(Check("LEAK.ret5d", False, "bilinmiyor", f"< {fmt_pct(p.leak_ret5d_max, 0)}", detail))
        codes.append("LEAKAGE_HALF")
        m_leak = p.leakage_half_multiplier
        return _edge_and_evidence(x, p, checks, codes, m_leak)
    leak = x.leakage_5d
    leak_ok = leak <= p.leak_ret5d_max
    halves = x.event_type in ("E1", "E2")
    leak_detail = (
        "Son 5 borsa gününde önceden fiyatlanma eşiği aşılmadı."
        if leak_ok
        else (
            f"Son 5 borsa gününde {accusative(fmt_pct(p.leak_ret5d_max, 0))} aşan yükseliş: boyut yarıya."
            if halves
            else f"Son 5 borsa gününde {accusative(fmt_pct(p.leak_ret5d_max, 0))} aşan yükseliş: atla."
        )
    )
    checks.append(
        Check("LEAK.ret5d", leak_ok, fmt_signed_pct(leak, 1), f"< {fmt_pct(p.leak_ret5d_max, 0)}", leak_detail)
    )
    if not leak_ok:
        if not halves:
            return checks, ["LEAKAGE_SKIP"], m_leak
        codes.append("LEAKAGE_HALF")
        m_leak = p.leakage_half_multiplier
    return _edge_and_evidence(x, p, checks, codes, m_leak)


def _edge_and_evidence(
    x: RuleInput, p: RuleParams, checks: list[Check], codes: list[str], m_leak: Decimal
) -> tuple[list[Check], list[str], Decimal]:
    if x.edge_unknown is not None:  # unknown is not "below cost": the row says what is missing
        code, detail = EDGE_UNKNOWN_TR.get(x.edge_unknown, EDGE_UNKNOWN_OTHER)
        threshold = f"≥ {fmt_ratio_x(p.min_edge_cost_ratio)}"
        checks.append(Check("EDGE.edge_cost", False, "bilinmiyor", threshold, detail))
        return checks, [*codes, code, "EDGE_UNKNOWN"], m_leak
    edge, cost = x.expected_edge_bps or 0.0, x.est_cost_bps or 0.0
    ratio = edge / cost if cost > 0 else 0.0
    edge_ok = cost > 0 and ratio >= p.min_edge_cost_ratio
    edge_detail = "Beklenen avantaj maliyetin en az iki katı." if edge_ok else "Avantaj maliyeti karşılamıyor."
    checks.append(
        Check("EDGE.edge_cost", edge_ok, fmt_ratio_x(ratio), f"≥ {fmt_ratio_x(p.min_edge_cost_ratio)}", edge_detail)
    )
    if not edge_ok:
        return checks, [*codes, "EDGE_BELOW_COST"], m_leak
    if x.late_move is not None:  # late mode only (kaptan.rules.late): the on-time path never has a move
        late = late_check(x.late_move, edge)
        checks.append(late)
        if not late.passed:
            return checks, [*codes, LATE_CODE], m_leak
    n = x.evidence_n or 0
    n_ok = n >= p.min_evidence_n and x.evidence_card_id is not None
    n_detail = "Yeterli sayıda benzer olay var." if n_ok else "Benzer olay sayısı yetersiz."
    checks.append(Check("EVIDENCE.n_min", n_ok, str(n), f"≥ {p.min_evidence_n}", n_detail))
    if not n_ok:
        codes.append("NO_EVIDENCE")
    return checks, codes, m_leak


def decide(x: RuleInput, params: RuleParams = DEFAULT_PARAMS) -> RuleResult:
    """PROPOSE only when every agent is healthy, the event's rules pass and the common checks pass."""
    hold = _hold_check(x, params)
    if hold is not None:
        code, check = hold
        return RuleResult("HOLD", (code,), (check,), params.rules_hash)

    rules = EVENT_RULES.get(x.event_type)
    if rules is None:
        check = Check("AVOID.not_event", False, x.event_type, "E1–E4", "E1–E4 olayı değil: işlem yok.")
        return RuleResult("NO_TRADE", ("E_RULE_NOT_MET",), (check,), params.rules_hash)

    codes: list[str] = []
    trace: list[Check] = []
    if x.skeptic_ran and x.skeptic_veto:
        codes.append("SKEPTIC_VETO")
    if x.avoid_listed:
        codes.append("AVOID_LIST")
        trace.append(Check("AVOID.list", False, x.ticker, "kaçınma listesi dışı", "Hisse kaçınma listesinde."))

    met = True
    for rule in rules:
        check = rule(x, params)
        trace.append(check)
        if not check.passed:
            met = False
            break
    m_leak = Decimal(1)
    if met:
        common, common_codes, m_leak = _common_checks(x, params)
        trace.extend(common)
        codes.extend(common_codes)
    else:
        codes.append(f"{x.event_type}_RULE_NOT_MET")

    if x.any_injection_flag:
        codes.append("INJECTION_REVIEW")
    blocking = {
        "SKEPTIC_VETO", "AVOID_LIST", "NO_EVIDENCE", "LEAKAGE_SKIP", "EDGE_BELOW_COST", "EDGE_UNKNOWN", LATE_CODE,
    }  # fmt: skip
    proposes = met and not blocking.intersection(codes)
    if proposes:
        codes.append(f"{x.event_type}_RULE_MET")
    # every rule passed but edge/cost could not be priced: unknown waits (HOLD), it is never a "no" on a guess
    final = {"SKEPTIC_VETO", "AVOID_LIST", "LEAKAGE_SKIP"}
    unknown = "EDGE_UNKNOWN" in codes and not final.intersection(codes)
    outcome: Outcome = "PROPOSE" if proposes else ("HOLD" if unknown else "NO_TRADE")
    return RuleResult(
        outcome,
        _sort_codes(codes),
        tuple(trace),
        params.rules_hash,
        leakage_multiplier=m_leak,
        escalate=x.any_injection_flag,
    )
