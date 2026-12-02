"""The `guard` agent in live mode (09 §3 L2+L3, 05 §8): Llama Prompt Guard 2 on Groq + Turkish rules.

The (masked) text is cut into chunks of `chunk_chars` (≈ 480 tokens of Turkish prose), the first `max_chunks`
of them are scored and the score is the maximum. Tables and long numbers tokenise denser than prose, so a chunk
can still be over the model's 512-token context: Groq answers "Please reduce the length" and that chunk is split
in two at a space and both halves are scored (`split_in_two`), at most `MAX_CALLS_FACTOR × max_chunks` calls.
Prompt Guard does not officially support Turkish, so the rule list
(`injection_rules_tr`) runs on the whole text and a hit lifts the score to `rule_score` (0.95), above the
graph's 0.90 quarantine line: a flagged text goes guard → compliance (RET) and never reaches a trade.
If Prompt Guard is unreachable or out of quota, the score is rules-only (09 RB-6) and `extra` says so.
Unknown classifier output fails closed (score 1.0).
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Final

import httpx
from pydantic import SecretStr

from kaptan.llm.budget import Budget
from kaptan.llm.injection_rules_tr import rule_hits
from kaptan.llm.provider import LLMRequest, LLMResult, LLMUsage, ProviderError
from kaptan.llm.registry import GuardSpec, ProviderSpec
from kaptan.llm.transport import PromptTooLongError, QuotaExhaustedError, Sleep, post_json

log = logging.getLogger("kaptan.llm")
GUARD_PROVIDER: Final = "prompt_guard"
_MALICIOUS: Final = frozenset({"MALICIOUS", "JAILBREAK", "INJECTION", "UNSAFE"})
_BENIGN: Final = frozenset({"BENIGN", "SAFE"})
#: A too-long chunk is split, not dropped; calls stay bounded (05 §8 plans ≤ 8; every chunk split once = 3×).
MAX_CALLS_FACTOR: Final = 3
#: A piece this short is never over 512 tokens: a "too long" answer for it is not about length.
MIN_SPLIT_CHARS: Final = 100


def to_score(content: str | None) -> float:
    raw = (content or "").strip().upper()
    if raw in _MALICIOUS:
        return 1.0
    if raw in _BENIGN:
        return 0.0
    try:
        value = float(raw)
    except ValueError:
        return 1.0  # fail closed: unknown output = suspicious
    return min(1.0, max(0.0, value))


def chunks(text: str, size: int, limit: int) -> list[str]:
    parts = [text[i : i + size] for i in range(0, len(text), size)] or [""]
    return parts[:limit]


def split_in_two(text: str) -> tuple[str, str]:
    """Halves cut at the whitespace nearest the middle (a number is never cut), else exactly in the middle."""
    mid = len(text) // 2
    left, right = text.rfind(" ", 0, mid + 1), text.find(" ", mid)
    cuts = [c for c in (left, right) if 0 < c < len(text) - 1]
    cut = min(cuts, key=lambda c: abs(c - mid)) if cuts else mid
    return text[:cut], text[cut:].lstrip(" ")


class PromptGuardClient:
    def __init__(
        self, groq: ProviderSpec, spec: GuardSpec, key: SecretStr, http: httpx.AsyncClient, budget: Budget,
        *, sleep: Sleep | None = None,
    ) -> None:  # fmt: skip
        self._url = f"{groq.base_url.rstrip('/')}/chat/completions"
        self._spec, self._key, self._http, self._budget = spec, key, http, budget
        self._sleep: Sleep = sleep or asyncio.sleep
        self.model_id = spec.model

    async def _score_one(self, part: str, headers: dict[str, str]) -> tuple[float, int]:
        await self._budget.reserve(GUARD_PROVIDER)
        payload = {"model": self._spec.model, "messages": [{"role": "user", "content": part}]}
        try:
            reply = await post_json(
                self._http, self._url, provider=GUARD_PROVIDER, headers=headers, payload=payload,
                timeout_s=self._spec.timeout_s, max_retries=1,
                sleep=self._sleep,
            )  # fmt: skip
        except QuotaExhaustedError:
            await self._budget.mark_exhausted(GUARD_PROVIDER)
            raise
        choices = reply.body.get("choices") or [{}]
        return to_score((choices[0].get("message") or {}).get("content")), reply.latency_ms

    async def score(self, text: str) -> tuple[float, int, int]:
        """(max score, pieces scored, total latency ms). A piece over the context is split, never skipped: when the
        call bound or the minimum size is reached first, the error propagates (rules only, 09 RB-6)."""
        headers = {"Authorization": f"Bearer {self._key.get_secret_value()}", "Content-Type": "application/json"}
        pending = chunks(text, self._spec.chunk_chars, self._spec.max_chunks)
        best, latency, scored, calls = 0.0, 0, 0, 0
        max_calls = MAX_CALLS_FACTOR * self._spec.max_chunks
        while pending:
            part, pending = pending[0], pending[1:]
            calls += 1
            try:
                value, ms = await self._score_one(part, headers)
            except PromptTooLongError:
                if len(part) < MIN_SPLIT_CHARS or calls + len(pending) + 2 > max_calls:
                    raise
                log.info("prompt guard: a %d-char piece is over the context; scoring it in two halves", len(part))
                pending = [*split_in_two(part), *pending]
                continue
            best, latency, scored = max(best, value), latency + ms, scored + 1
        return best, scored, latency


class GuardProvider:
    """Answers `agent="guard"` requests with `{"injection_score": float}` (the graph's contract)."""

    name = "guard"

    def __init__(self, client: PromptGuardClient | None, spec: GuardSpec) -> None:
        self._client = client
        self._spec = spec

    async def complete(self, request: LLMRequest) -> LLMResult:
        text = request.document or ""
        hits = rule_hits(text)
        extra: dict[str, Any] = {"rule_hits": [f"{h.rule}: “{h.excerpt}”" for h in hits]}
        pg_score: float | None = None
        n_chunks = latency = 0
        if self._client is not None:
            try:
                pg_score, n_chunks, latency = await self._client.score(text)
            except ProviderError as exc:  # 09 RB-6: Prompt Guard down → rules only
                log.warning("prompt guard unavailable, rules only: %s", exc)
                extra["prompt_guard"] = "unavailable"
        else:
            extra["prompt_guard"] = "not_configured"
        rule_score = self._spec.rule_score if hits else 0.0
        score = max(pg_score or 0.0, rule_score)
        extra |= {"prompt_guard_score": pg_score, "chunks_scored": n_chunks}
        model_id = self._client.model_id if self._client is not None and pg_score is not None else None
        usage = LLMUsage(model_id=model_id, latency_ms=latency)
        return LLMResult(output={"injection_score": round(score, 4)}, usage=usage, provider=self.name, extra=extra)
