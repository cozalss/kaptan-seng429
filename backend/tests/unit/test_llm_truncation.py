"""Cut-off answers and oversized Groq requests (live defect 2026-12-02, run-live-1705646, AKFIS E2).

Evidence/Reader answers were cut at max_tokens ("Unterminated string") on Gemini and DeepSeek, and Groq refused
12–13k-token requests against its 8000 tokens-per-minute limit (HTTP 413): every link failed → HOLD.agent_failed.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

import httpx
import pytest
import respx
from pydantic import SecretStr

from kaptan.domain.schemas.agents import ClassifierOutput
from kaptan.llm.clients import GeminiClient, Message, OpenAICompatClient, RawAnswer
from kaptan.llm.fit import fit_request
from kaptan.llm.jsonout import parse_object
from kaptan.llm.prompts import render_user
from kaptan.llm.provider import LLMRequest, LLMResult, LLMUsage, ProviderChain, ProviderError
from kaptan.llm.structured import StructuredProvider
from kaptan.llm.transport import InvalidOutputError, TruncatedOutputError
from tests.harness.replay import default_cassette
from tests.unit.llm_support import DEEPSEEK_URL, GEMINI_URL, MODELS, chat_body, fresh_budget, gemini_body, no_sleep

REC = next(r for r in default_cassette()._by_fp.values() if r.run_id == "run-demo-e3-ornek")
CLASSIFIER = json.dumps(dict(REC.outputs["classifier"]))


def _request(document: str = "Şirketimiz sözleşme imzalamıştır.", **ctx: Any) -> LLMRequest:
    return LLMRequest(
        agent="classifier", prompt_version="classifier@1.1.0", inputs={"ticker": "ORNEK"},
        output_schema=ClassifierOutput, document=document, context={"ticker": "ORNEK", **ctx}, max_output_tokens=500,
    )  # fmt: skip


class _Scripted:
    name = "scripted"
    model_id = "scripted-1"

    def __init__(self, *answers: str | Exception) -> None:
        self.answers = list(answers)
        self.limits: list[int] = []
        self.users: list[str] = []

    async def generate(
        self, system: str, messages: Sequence[Message], schema: Mapping[str, Any] | None, max_tokens: int
    ) -> RawAnswer:
        self.limits.append(max_tokens)
        self.users.append(messages[0].content)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return RawAnswer(answer, self.model_id, 100, 50, 10)


def _cut(provider: str = "scripted") -> TruncatedOutputError:
    return TruncatedOutputError(f"{provider}: answer cut off at max tokens", provider=provider)


# ── the clients name a cut-off answer explicitly ───────────────────────────────────────────────────


@respx.mock
async def test_gemini_max_tokens_finish_is_a_truncation() -> None:
    body = gemini_body('{"status": "ok", "summary_tr": "yarım')
    body["candidates"][0]["finishReason"] = "MAX_TOKENS"
    respx.post(GEMINI_URL).mock(return_value=httpx.Response(200, json=body))
    async with httpx.AsyncClient() as http:
        client = GeminiClient("gemini", MODELS.providers["gemini"], SecretStr("k"), http, sleep=no_sleep)
        with pytest.raises(TruncatedOutputError) as err:
            await client.generate("S", [Message("user", "U")], None, 100)
    assert err.value.retryable and isinstance(err.value, InvalidOutputError)


@respx.mock
async def test_chat_length_finish_is_a_truncation() -> None:
    body = chat_body('{"status": "ok", "summary_tr": "yarım', model="deepseek-flash")
    body["choices"][0]["finish_reason"] = "length"
    respx.post(DEEPSEEK_URL).mock(return_value=httpx.Response(200, json=body))
    async with httpx.AsyncClient() as http:
        client = OpenAICompatClient("deepseek", MODELS.providers["deepseek"], SecretStr("k"), http, sleep=no_sleep)
        with pytest.raises(TruncatedOutputError):
            await client.generate("S", [Message("user", "U")], None, 100)


def test_parse_takes_the_outermost_object_and_never_a_cut_one() -> None:
    assert parse_object('{"a": {"b": "}"}} ve bir not {x}', provider="p") == {"a": {"b": "}"}}
    assert parse_object('```json\n{"a": 1}\n``` tamam', provider="p") == {"a": 1}
    for cut in ('{"a": "yarım', '{"a": 1, ', '```json\n{"a": [1, 2'):
        with pytest.raises(InvalidOutputError):
            parse_object(cut, provider="p")


def test_registry_gives_the_long_answers_room() -> None:
    for agent, floor in (("evidence", 3_000), ("reader", 2_000), ("skeptic", 1_800)):
        assert MODELS.max_output_tokens(agent, LLMRequest(agent, f"{agent}@1.1.0", {}).max_output_tokens) >= floor
    assert MODELS.providers["groq"].max_request_tokens == 8_000
    assert MODELS.providers["gemini"].max_request_tokens is None


# ── a cut answer: one retry with a larger budget, then the next provider ───────────────────────────


async def test_truncated_answer_is_retried_once_with_a_larger_budget() -> None:
    client = _Scripted(_cut(), CLASSIFIER)
    result = await StructuredProvider(client, fresh_budget()).complete(_request())
    assert client.limits == [500, 1_000]
    assert result.output["status"] == "ok" and result.extra["repaired"] is False


async def test_cut_twice_fails_over_without_a_repair_turn() -> None:
    client = _Scripted(_cut(), _cut())
    with pytest.raises(TruncatedOutputError) as err:
        await StructuredProvider(client, fresh_budget()).complete(_request())
    assert err.value.retryable and client.limits == [500, 1_000]


async def test_chain_moves_past_cut_answers_and_holds_only_when_all_fail() -> None:
    class _Fixed:
        def __init__(self, name: str, outcome: Exception | None) -> None:
            self.name, self.outcome = name, outcome

        async def complete(self, request: LLMRequest) -> LLMResult:
            if self.outcome is not None:
                raise self.outcome
            return LLMResult({"ok": True}, LLMUsage("m"), provider=self.name)

    too_big = ProviderError("groq: request too large", provider="groq")
    ok = await ProviderChain([_Fixed("gemini", _cut("gemini")), _Fixed("deepseek", None)]).complete(_request())
    assert ok.provider == "deepseek"
    with pytest.raises(ProviderError):
        await ProviderChain([_Fixed("gemini", _cut("gemini")), _Fixed("groq", too_big)]).complete(_request())


# ── Groq: fit the request into its tokens-per-minute limit, or skip it ─────────────────────────────


def _size(request: LLMRequest, system_chars: int = 0) -> int:
    return system_chars + len(render_user(request.context, request.document or "", "0" * 16))


def test_a_small_request_is_left_alone() -> None:
    request = _request()
    assert fit_request(request, fixed_chars=6_000, limit_tokens=8_000, overhead_tokens=768) == request


def test_oversized_request_drops_similar_then_trims_the_document_tail() -> None:
    similar = [{"ref_id": f"doc:{i}", "title": "benzer bildirim başlığı " * 3} for i in range(10)]
    request = _request(document="Baş kısım. " + "uzun metin " * 4_000, similar_disclosures=similar)
    fitted = fit_request(request, fixed_chars=6_000, limit_tokens=8_000, overhead_tokens=768)
    assert fitted is not None
    assert "similar_disclosures" not in fitted.context and fitted.context["ticker"] == "ORNEK"
    assert fitted.document is not None and fitted.document.startswith("Baş kısım.")
    assert len(fitted.document) < len(request.document or "")
    est = (6_000 + _size(fitted)) // 3 + fitted.max_output_tokens + 768
    assert est <= 8_000
    assert fit_request(request, fixed_chars=6_000, limit_tokens=8_000, overhead_tokens=768) == fitted  # deterministic


def test_candidates_are_trimmed_from_the_tail_and_output_shrinks_last() -> None:
    cands = [{"ref_id": f"evt:{i}", "title": "aday olay başlığı " * 6} for i in range(40)]
    request = replace(_request(document="kısa", candidates=cands), max_output_tokens=3_500)
    fitted = fit_request(request, fixed_chars=9_000, limit_tokens=8_000, overhead_tokens=768)
    assert fitted is not None
    kept = fitted.context["candidates"]
    assert len(kept) == 10 and kept == cands[:10]
    assert 1_750 <= fitted.max_output_tokens < 3_500


def test_a_request_that_cannot_fit_is_none() -> None:
    assert fit_request(_request(), fixed_chars=30_000, limit_tokens=8_000, overhead_tokens=768) is None


async def test_groq_skips_a_request_it_cannot_fit_without_calling() -> None:
    client = _Scripted(CLASSIFIER)
    provider = StructuredProvider(client, fresh_budget(), request_token_limit=1_000, output_overhead_tokens=768)
    with pytest.raises(ProviderError) as err:
        await provider.complete(_request())
    assert err.value.retryable and "too large" in str(err.value) and client.limits == []


async def test_groq_sends_the_trimmed_document() -> None:
    client = _Scripted(CLASSIFIER)
    provider = StructuredProvider(client, fresh_budget(), request_token_limit=8_000, output_overhead_tokens=768)
    result = await provider.complete(_request(document="Baş. " + "uzun metin " * 4_000))
    assert len(client.users[0]) < 20_000 and "Baş." in client.users[0]
    assert result.extra["trimmed"] is True
