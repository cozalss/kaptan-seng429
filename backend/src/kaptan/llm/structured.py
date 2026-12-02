"""`StructuredProvider`: one live model behind the `LLMProvider` protocol.

Per request: load the versioned prompt → reserve budget → call → record usage → parse + schema-check.
Invalid JSON / schema mismatch gets exactly one repair attempt on the same model (05 §2.4: previous raw
output + the validation error + "return only the corrected JSON"); a second failure is a retryable
`ProviderError`, so the chain may try the next provider. A daily-quota 429 marks the provider exhausted.
An answer cut off at the output limit is never repaired: one retry with twice the budget, then the next provider.
A provider with a per-request token ceiling (Groq's TPM) gets a request trimmed to fit (`kaptan.llm.fit`) or none.
The text it receives is already masked (the live router masks before any provider sees it).
"""

from __future__ import annotations

import json
import logging
import typing
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel

from kaptan.llm.budget import Budget
from kaptan.llm.clients import Message, ModelClient, RawAnswer
from kaptan.llm.fit import CHARS_PER_TOKEN, SAFETY, fit_request
from kaptan.llm.jsonout import parse_object, portable_schema, repair_message, validate_against
from kaptan.llm.prompts import PromptNotFoundError, PromptSpec, load_prompt, new_nonce, render_user
from kaptan.llm.provider import LLMRequest, LLMResult, LLMUsage, ProviderError
from kaptan.llm.registry import Pricing
from kaptan.llm.transport import InvalidOutputError, QuotaExhaustedError, TruncatedOutputError

log = logging.getLogger("kaptan.llm")
#: Ceiling of the one larger retry after a cut-off answer.
MAX_OUTPUT_TOKENS = 8_192


def event_type_of(request: LLMRequest) -> str | None:
    """The Reader's event type: from the trusted context, else the schema's `kind` literal."""
    declared = request.context.get("event_type")
    if isinstance(declared, str):
        return declared
    schema = request.output_schema
    if schema is None or "kind" not in schema.model_fields:
        return None
    args = typing.get_args(schema.model_fields["kind"].annotation)
    return str(args[0]) if args else None


def prompt_for(request: LLMRequest) -> PromptSpec:
    try:
        return load_prompt(request.prompt_version, event_type_of(request))
    except PromptNotFoundError as exc:
        raise ProviderError(f"prompt: {exc}", provider="prompts", retryable=False) from None


@dataclass(slots=True)
class _Tally:
    tokens_in: int = 0
    tokens_out: int = 0
    latency_ms: int = 0
    cost_usd: float = 0.0
    model_id: str = ""


class StructuredProvider:
    def __init__(
        self,
        client: ModelClient,
        budget: Budget,
        *,
        pricing: Pricing | None = None,
        max_attempts: int = 1,
        request_token_limit: int | None = None,
        output_overhead_tokens: int = 0,
    ) -> None:
        self.name = client.name
        self._client = client
        self._budget = budget
        self._pricing = pricing
        self._max_attempts = max_attempts  # one call's transport tries: a timed-out try may still be billed
        self._request_limit = request_token_limit  # prompt + max_tokens of one request (Groq TPM), None = no limit
        self._overhead = output_overhead_tokens  # tokens the client adds on top of max_tokens (reasoning)

    def _estimate(self, chars: int, max_tokens: int) -> tuple[int, float]:
        est_in = chars // CHARS_PER_TOKEN
        cost = 0.0 if self._pricing is None else self._pricing.cost_usd(est_in, max_tokens)
        return est_in + max_tokens, cost

    async def _call(
        self, system: str, messages: list[Message], schema: Mapping[str, Any] | None, max_tokens: int, tally: _Tally
    ) -> RawAnswer:
        chars = len(system) + sum(len(m.content) for m in messages)
        est_tokens, est_cost = self._estimate(chars, max_tokens)
        worst_cost = est_cost * self._max_attempts  # the cost cap holds even if every try is billed in full
        await self._budget.reserve(self.name, est_tokens=est_tokens, est_cost_usd=worst_cost)
        try:
            raw = await self._client.generate(system, messages, schema, max_tokens)
        except QuotaExhaustedError:
            await self._budget.mark_exhausted(self.name)
            raise
        except ProviderError:
            await self._budget.record(self.name, tokens_in=0, tokens_out=0, cost_usd=worst_cost)
            raise
        cost = 0.0 if self._pricing is None else self._pricing.cost_usd(raw.tokens_in, raw.tokens_out, raw.cache_hit_in)
        await self._budget.record(self.name, tokens_in=raw.tokens_in, tokens_out=raw.tokens_out, cost_usd=cost)
        tally.tokens_in += raw.tokens_in
        tally.tokens_out += raw.tokens_out
        tally.latency_ms += raw.latency_ms
        tally.cost_usd += cost
        tally.model_id = raw.model_id
        return raw

    def _fits(self, chars: int, max_tokens: int) -> bool:
        if self._request_limit is None:
            return True
        return chars // CHARS_PER_TOKEN + max_tokens + self._overhead <= int(self._request_limit * SAFETY)

    def _fit(self, request: LLMRequest, fixed_chars: int) -> LLMRequest:
        if self._request_limit is None:
            return request
        fitted = fit_request(
            request, fixed_chars=fixed_chars, limit_tokens=self._request_limit, overhead_tokens=self._overhead
        )
        if fitted is None:
            raise ProviderError(
                f"{self.name}: request too large for its {self._request_limit}-token limit", provider=self.name
            )
        return fitted

    async def _answer(
        self, system: str, messages: list[Message], schema: Mapping[str, Any] | None, limit: int, tally: _Tally
    ) -> tuple[RawAnswer, int]:
        """One call; an answer cut off at `limit` gets one retry with twice the budget (if it still fits)."""
        try:
            return await self._call(system, messages, schema, limit, tally), limit
        except TruncatedOutputError:
            bigger = min(limit * 2, MAX_OUTPUT_TOKENS)
            chars = len(system) + len(json.dumps(schema or {})) + sum(len(m.content) for m in messages)
            if bigger <= limit or not self._fits(chars, bigger):
                raise
            log.warning("llm %s: answer cut off at %d tokens, retrying with %d", self.name, limit, bigger)
            return await self._call(system, messages, schema, bigger, tally), bigger

    def _check(self, schema: type[BaseModel] | None, raw: RawAnswer) -> dict[str, Any]:
        return validate_against(schema, parse_object(raw.text, provider=self.name), provider=self.name)

    async def complete(self, request: LLMRequest) -> LLMResult:
        prompt = prompt_for(request)
        nonce = new_nonce()
        system = prompt.system(nonce)
        schema = None if request.output_schema is None else portable_schema(request.output_schema)
        fitted = self._fit(request, len(system) + len(json.dumps(schema or {}, ensure_ascii=False)))
        user = Message("user", render_user(fitted.context, fitted.document or "", nonce))
        tally = _Tally(model_id=self._client.model_id)
        repaired = False
        raw: RawAnswer | None = None
        limit = fitted.max_output_tokens
        try:
            raw, limit = await self._answer(system, [user], schema, limit, tally)
            output = self._check(request.output_schema, raw)
        except TruncatedOutputError:
            raise  # cut off twice: never repaired from a partial object, the chain moves on
        except InvalidOutputError as first:
            repaired = True
            history = [user] if raw is None else [user, Message("assistant", raw.text)]
            retry = [*history, Message("user", repair_message(first))]
            output = self._check(request.output_schema, await self._call(system, retry, schema, limit, tally))
        usage = LLMUsage(
            model_id=tally.model_id,
            tokens_in=tally.tokens_in,
            tokens_out=tally.tokens_out,
            latency_ms=tally.latency_ms,
        )
        extra = {
            "prompt_sha256": prompt.sha256,
            "repaired": repaired,
            "trimmed": fitted is not request,
            "cost_usd": round(tally.cost_usd, 6),
        }
        return LLMResult(output=output, usage=usage, provider=self.name, extra=extra)
