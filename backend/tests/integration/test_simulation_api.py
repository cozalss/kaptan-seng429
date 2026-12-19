"""POST /simulation/run against Postgres: the real graph streams back, and not one row anywhere changes."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from asgi_lifespan import LifespanManager

from kaptan.api.deps import settings_dep
from kaptan.api.routers.simulation import simulation_deps
from kaptan.db import connect
from kaptan.settings import Settings
from kaptan.simulation.run import SimDeps
from tests.conftest import login
from tests.harness.app import create_test_app
from tests.harness.replay import ReplayProvider, ReplayToolbox
from tests.harness.seed import SeedResult
from tests.unit.agent_fixtures import fixture_run

pytestmark = pytest.mark.integration

E3 = fixture_run("run-demo-e3-ornek")["explain"]
BODY = {
    "ticker": E3["run"]["ticker"],
    "company_name": E3["run"]["company_name"],
    "subject": "Yeni İş İlişkisi",
    "title": "Yeni iş ilişkisi (simülasyon)",
    "text": next(t["body"] for t in E3["texts"] if t["lang"] == "tr"),
}
TABLES = (
    "trading.agent_runs", "trading.approvals", "trading.trade_proposals", "trading.orders", "trading.llm_usage",
    "audit.audit_log", "ops.agent_feed", "core.disclosures", "core.day_counters",
)  # fmt: skip


@pytest.fixture
async def sim_client(seeded: SeedResult, migrated: Settings) -> AsyncIterator[httpx.AsyncClient]:
    app = create_test_app(migrated)
    app.dependency_overrides[settings_dep] = lambda: migrated
    app.dependency_overrides[simulation_deps] = lambda: SimDeps(provider=ReplayProvider(), tools=ReplayToolbox())
    async with LifespanManager(app) as manager:
        transport = httpx.ASGITransport(app=manager.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
            yield http


async def _counts(settings: Settings) -> dict[str, Any]:
    conn = await connect(settings.database_url.get_secret_value())
    try:
        out: dict[str, Any] = {}
        for t in TABLES:
            async with conn.cursor() as cur:
                await cur.execute(f"SELECT count(*) AS n, md5(coalesce(string_agg(x::text, ''), '')) AS h FROM {t} x")  # noqa: S608
                out[t] = dict(await cur.fetchone() or {})
        return out
    finally:
        await conn.close()


async def test_needs_a_session(sim_client: httpx.AsyncClient) -> None:
    assert (await sim_client.post("/api/v1/simulation/run", json=BODY)).status_code == 401
    assert (await sim_client.get("/api/v1/simulation/options")).status_code == 401


async def test_an_unknown_subject_is_refused(sim_client: httpx.AsyncClient) -> None:
    auth = {"Authorization": f"Bearer {(await login(sim_client))['access_token']}"}
    res = await sim_client.post(
        "/api/v1/simulation/run", json={**BODY, "subject": "Pay Bazında Devre Kesici Bildirimi"}, headers=auth
    )
    assert res.status_code == 422


class _Counting(ReplayProvider):
    """A replay provider that counts what it was asked: the front door must refuse before any call."""

    calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> Any:
        type(self).calls += 1
        return await super().complete(*args, **kwargs)


@pytest.mark.parametrize(
    ("change", "code", "says"),
    [
        ({"ticker": "TTG", "company_name": "tt"}, "unknown_ticker", "TTG diye bir BIST şirketi yok"),
        ({"text": "fenerbahçe şampiyon olucak mı bu arada sa"}, "not_a_notice", "KAP bildirimine benzemiyor"),
    ],
)
async def test_nonsense_is_refused_before_a_model_is_called(
    seeded: SeedResult, migrated: Settings, change: dict[str, str], code: str, says: str
) -> None:
    app = create_test_app(migrated)
    app.dependency_overrides[settings_dep] = lambda: migrated
    app.dependency_overrides[simulation_deps] = lambda: SimDeps(provider=_Counting(), tools=ReplayToolbox())
    _Counting.calls = 0
    async with LifespanManager(app) as manager:
        transport = httpx.ASGITransport(app=manager.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
            auth = {"Authorization": f"Bearer {(await login(http))['access_token']}"}
            res = await http.post("/api/v1/simulation/run", json={**BODY, **change}, headers=auth)
    assert res.status_code == 422, res.text
    assert res.json()["code"] == code and says in res.json()["detail"]
    assert _Counting.calls == 0


async def test_the_run_streams_back_and_nothing_is_written(sim_client: httpx.AsyncClient, migrated: Settings) -> None:
    auth = {"Authorization": f"Bearer {(await login(sim_client))['access_token']}"}
    options = (await sim_client.get("/api/v1/simulation/options", headers=auth)).json()
    assert BODY["subject"] in [o["subject"] for o in options["subjects"]]
    before = await _counts(migrated)
    res = await sim_client.post("/api/v1/simulation/run", json=BODY, headers=auth)
    assert res.status_code == 200 and res.headers["content-type"].startswith("application/x-ndjson")
    events = [json.loads(line) for line in res.text.splitlines() if line]
    assert events[0]["type"] == "accepted"
    assert events[-1]["type"] == "result", events[-1]
    assert [e["step"]["node"] for e in events if e["type"] == "step"][-1] == "approval"
    explain = events[-1]["explain"]
    assert explain["run"]["run_id"].startswith("sim-") and explain["approval"] is not None
    assert await _counts(migrated) == before
    # The simulated run is nowhere to be read back.
    assert (await sim_client.get(f"/api/v1/runs/{explain['run']['run_id']}/explain", headers=auth)).status_code == 404


async def test_without_a_model_key_the_live_page_says_so(seeded: SeedResult, migrated: Settings) -> None:
    app = create_test_app(migrated)
    no_keys = migrated.model_copy(update={"gemini_api_key": None, "deepseek_api_key": None, "groq_api_key": None,
                                          "azure_openai_api_key": None, "ollama_base_url": None})  # fmt: skip
    app.dependency_overrides[settings_dep] = lambda: no_keys
    async with LifespanManager(app) as manager:
        transport = httpx.ASGITransport(app=manager.app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
            auth = {"Authorization": f"Bearer {(await login(http))['access_token']}"}
            res = await http.post("/api/v1/simulation/run", json=BODY, headers=auth)
    assert res.status_code == 503 and res.json()["code"] == "no_model"


async def test_readiness_reads_the_facts_and_changes_nothing(sim_client: httpx.AsyncClient, migrated: Settings) -> None:
    assert (await sim_client.get("/api/v1/simulation/readiness")).status_code == 401
    auth = {"Authorization": f"Bearer {(await login(sim_client))['access_token']}"}
    before = await _counts(migrated)
    res = await sim_client.get("/api/v1/simulation/readiness", headers=auth)
    assert res.status_code == 200, res.text
    doc = res.json()
    assert set(doc) == {"model", "universe_day", "eligible", "warming_up", "past_disclosures", "event_returns", "ready"}
    assert doc["ready"] == (doc["model"] and doc["eligible"] > 0)
    assert await _counts(migrated) == before


RECENT_INDEX = 9_100_000_001
BUYBACK = "Payların Geri Alınmasına İlişkin Bildirim"
BUYBACK_TEXT = (
    "Şirketimiz 18.12.2026 tarihinde Borsa İstanbul'da ortalama 42,10 TL fiyattan 125.000 adet pay geri almıştır. "
    "Geri alınan payların sermayeye oranı yüzde 0,25 olup program kapsamındaki toplam geri alım "
    "tutarı 5.262.500 TL'dir."
)


async def test_recent_lists_real_notices_a_run_takes_as_they_are(
    sim_client: httpx.AsyncClient, migrated: Settings
) -> None:
    assert (await sim_client.get("/api/v1/simulation/recent")).status_code == 401
    conn = await connect(migrated.database_url.get_secret_value())
    try:
        async with conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO core.disclosures (disclosure_index, stock_codes, primary_ticker, company_name, "
                "disclosure_class, disclosure_type, subject, summary, reason, subject_route, subject_map_version, "
                "published_at, first_seen_at, available_at, ingest_source, origin) "
                "VALUES (%s, ARRAY[%s], %s, %s, 'ODA', 'ÖDA', %s, 'Pay geri alım işlemleri', 'NEW', 'E1', 'test', "
                "now() - interval '1 day', now() - interval '1 day', now() - interval '1 day', 'live', 'kap')",
                (RECENT_INDEX, BODY["ticker"], BODY["ticker"], BODY["company_name"], BUYBACK),
            )
            await cur.execute(
                "INSERT INTO core.disclosure_texts (disclosure_index, lang, body) VALUES (%s, 'tr', %s)",
                (RECENT_INDEX, BUYBACK_TEXT),
            )
        await conn.commit()
        auth = {"Authorization": f"Bearer {(await login(sim_client))['access_token']}"}
        assert (await sim_client.get("/api/v1/simulation/recent?limit=0", headers=auth)).status_code == 422
        res = await sim_client.get("/api/v1/simulation/recent?limit=12", headers=auth)
        assert res.status_code == 200, res.text
        notices = res.json()["notices"]
        mine = [n for n in notices if n["disclosure_index"] == RECENT_INDEX]
        assert len(mine) == 1
        assert mine[0]["route"] == "E1"  # a buyback is read whether or not the stock is in the universe (R03)
        assert (mine[0]["ticker"], mine[0]["subject"], mine[0]["text"]) == (BODY["ticker"], BUYBACK, BUYBACK_TEXT)
        assert len(notices) <= 12
    finally:
        async with conn.cursor() as cur:
            await cur.execute("DELETE FROM core.disclosure_texts WHERE disclosure_index = %s", (RECENT_INDEX,))
            await cur.execute("DELETE FROM core.disclosures WHERE disclosure_index = %s", (RECENT_INDEX,))
        await conn.commit()
        await conn.close()
