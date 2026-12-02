"""Fit one request into a provider's per-request token ceiling (Groq free tier: 8000 tokens per minute).

Groq counts prompt + `max_tokens` of a single request against its TPM limit and answers HTTP 413 when that is
over (2026-12-02: 12–13k requested for evidence/skeptic). Before such a call the request is trimmed
deterministically, least important first, until the estimate fits:

1. drop `similar_disclosures` (background only, never cited);
2. cut the disclosure text's tail (the head carries the facts; never below `MIN_DOCUMENT_CHARS`);
3. drop candidates from the tail (they arrive ranked; never below `MIN_CANDIDATES`);
4. lower the output budget (never below half of what was asked).

Nothing fits → `None`: the caller skips this provider and the chain moves on.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from typing import Final

from kaptan.llm.prompts import render_user
from kaptan.llm.provider import LLMRequest

CHARS_PER_TOKEN: Final = 3  # conservative for Turkish text (≈1.5–2× English token use, 05 §1.5)
SAFETY: Final = 0.9  # the estimate is approximate: aim under the ceiling
MIN_DOCUMENT_CHARS: Final = 1_500
MIN_CANDIDATES: Final = 10
TRIM_MARK: Final = "\n[… metnin kalanı uzunluk sınırı nedeniyle kısaltıldı]"
_NONCE: Final = "0" * 16  # same length as `new_nonce()`


def estimate_tokens(request: LLMRequest, fixed_chars: int, overhead_tokens: int) -> int:
    """Prompt estimate (system + schema + user message) plus the output the provider reserves."""
    user = render_user(request.context, request.document or "", _NONCE)
    return (fixed_chars + len(user)) // CHARS_PER_TOKEN + request.max_output_tokens + overhead_tokens


def _trim_document(request: LLMRequest, excess_tokens: int) -> LLMRequest:
    doc = request.document or ""
    keep = max(MIN_DOCUMENT_CHARS, len(doc) - excess_tokens * CHARS_PER_TOKEN - len(TRIM_MARK))
    return request if keep >= len(doc) else replace(request, document=doc[:keep] + TRIM_MARK)


def _trim_candidates(request: LLMRequest, fits: Callable[[LLMRequest], bool]) -> LLMRequest:
    candidates = request.context.get("candidates")
    if not isinstance(candidates, list):
        return request
    n = len(candidates)
    while n > MIN_CANDIDATES:
        n -= 1
        trimmed = replace(request, context={**request.context, "candidates": candidates[:n]})
        if fits(trimmed):
            return trimmed
    return replace(request, context={**request.context, "candidates": candidates[:n]})


def fit_request(request: LLMRequest, *, fixed_chars: int, limit_tokens: int, overhead_tokens: int) -> LLMRequest | None:
    """`request` itself when it fits, a trimmed copy when trimming helps, else `None` (skip the provider)."""
    target = int(limit_tokens * SAFETY)

    def excess(r: LLMRequest) -> int:
        return estimate_tokens(r, fixed_chars, overhead_tokens) - target

    def fits(r: LLMRequest) -> bool:
        return excess(r) <= 0

    if fits(request):
        return request
    out = replace(request, context={k: v for k, v in request.context.items() if k != "similar_disclosures"})
    if not fits(out):
        out = _trim_document(out, excess(out))
    if not fits(out):
        out = _trim_candidates(out, fits)
    if not fits(out):
        floor = request.max_output_tokens // 2
        out = replace(out, max_output_tokens=max(floor, out.max_output_tokens - excess(out)))
    return out if fits(out) else None
