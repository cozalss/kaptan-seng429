"""A backend on the fixture day for the panel's Playwright suite (`npm run e2e:api`). Tests only.

    uv run python -m tests.harness.serve --port 8000      # DATABASE_URL + DATABASE_OWNER_URL of a throwaway database

Migrates and seeds that database (and empties its own Redis database), serves the production app with the fixed
clock and adds two routes no running system has: `POST /api/v1/demo/reset` (seed again, clock back to 13:40, the
test's scenario: tests/harness/e2e_state.py) and `POST /api/v1/demo/tamper`. The reset needs no sign-in, so a test
that changed the password can still start the next one clean. The passphrase is the suite's own (E2E_PASSPHRASE,
default kaptan2026).

What the API alone does not do is played here, in-process: the three workers beat (unless the scenario says one
is down), the backup container answers "Şimdi yedek al", and Telegram, ntfy and the phone are fakes
(tests/harness/outside.py). Nothing leaves the machine.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import os
import tempfile
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Final

import uvicorn
from fastapi import APIRouter, FastAPI, Request, Response
from pydantic import BaseModel, Field, SecretStr

from kaptan.api.deps import CurrentUser, settings_dep
from kaptan.api.loop import run
from kaptan.api.main import API_PREFIX
from kaptan.auth.passphrase import hash_passphrase
from kaptan.db import connect
from kaptan.ops.heartbeat import LAST_POLL_KEY, WORKERS, beat, hb_key, note_poll
from kaptan.ops.migrate import upgrade
from kaptan.settings import Settings, get_settings
from tests.harness.app import create_test_app
from tests.harness.clock import FIXTURE_ANCHOR
from tests.harness.e2e_state import PanelFixtures, Scenario, settle
from tests.harness.fixtures import DemoFixtures
from tests.harness.outside import Outside, install
from tests.harness.seed import reseed
from tests.harness.tamper import set_tamper

log = logging.getLogger("tests.harness.serve")

#: The fake workers' rhythm (the real ones beat every 15 s; the backup loop looks every 15 s).
TICK_S: Final = 1.0
#: A stale KAP poll is older than kaptan.ops.system_status.POLL_STALE_S.
STALE_POLL: Final = timedelta(hours=1)
#: The fake ntfy topic of the "a phone is set up" scenario (never sent anywhere).
NTFY_TOPIC: Final = "kaptan-e2e-topic-0001"
#: The nightly backups the folder holds on a fresh day (the double's three nights).
BACKUP_NIGHTS: Final = 3
WORKER_OF: Final = {"ingest_down": "ingest_worker", "agents_down": "agent_worker", "scheduler_down": "scheduler"}


class TamperBody(BaseModel):
    on: bool


class ResetBody(BaseModel):
    """The panel's MockSeed (e2e/helpers.ts); every field optional, nothing = the plain fresh day."""

    fresh: bool = False
    problems: list[str] = Field(default_factory=list, max_length=8)
    deferred: int = Field(default=0, ge=0, le=50)
    deferred_reason: str | None = Field(default=None, max_length=200)
    ntfy: bool = False
    failing: bool = False

    def scenario(self) -> Scenario:
        return Scenario(
            fresh=self.fresh,
            problems=tuple(self.problems),
            deferred=self.deferred,
            deferred_reason=self.deferred_reason,
            ntfy=self.ntfy,
            failing=self.failing,
        )


@dataclass(slots=True)
class Harness:
    """What a reset changes: the settings the app reads, the scenario the fake workers follow."""

    base: Settings
    backups: Path
    settings: Settings
    scenario: Scenario = field(default_factory=Scenario)
    outside: Outside = field(default_factory=Outside)


def harness_settings() -> Settings:
    base = get_settings()
    passphrase = os.environ.get("E2E_PASSPHRASE", "kaptan2026")
    return base.model_copy(
        update={
            "llm_mode": "replay",
            "kap_live": False,
            "prices_live": False,
            "passphrase_hash": SecretStr(hash_passphrase(passphrase)),
            "alert_ntfy_topic": None,
            "alert_smtp_host": None,
            "alert_telegram_bot_token": None,
            "cloud_watcher_url": None,
        }
    )


def settings_for(base: Settings, scenario: Scenario, backups: Path) -> Settings:
    update: dict[str, Any] = {"backup_mount": str(backups), "kaptan_backup_dir": str(backups)}
    if scenario.ntfy:
        update["alert_ntfy_topic"] = SecretStr(NTFY_TOPIC)
    return base.model_copy(update=update)


def _owner_url(settings: Settings) -> str:
    if settings.database_owner_url is None:
        raise SystemExit("DATABASE_OWNER_URL is not set")
    return settings.database_owner_url.get_secret_value()


def write_backup_file(folder: Path, at: datetime, size: int = 4_200_000) -> None:
    (folder / f"kaptan-{at.astimezone(UTC):%Y%m%dT%H%M%S}Z.dump").write_bytes(b"\0" * size)


def fill_backups(folder: Path, scenario: Scenario, fixture_now: datetime) -> None:
    """The backup folder of the day: three nightly dumps (none when the scenario says no backup was ever taken)."""
    for old in folder.glob("kaptan-*.dump"):
        old.unlink()
    if "backup_never" in scenario.problems:
        return
    last = fixture_now - timedelta(days=1)
    for n in range(BACKUP_NIGHTS):
        write_backup_file(folder, last - timedelta(days=n), size=4_200_000 - n * 31_000)


async def seed_once(harness: Harness, *, fixture_now: datetime | None = None) -> Any:
    owner = await connect(_owner_url(harness.base))
    try:
        result = await reseed(owner, PanelFixtures(), wipe="delete")
        now = fixture_now or FIXTURE_ANCHOR
        await settle(owner, harness.scenario, started=result.started_at, fixture_now=now, real_now=datetime.now(UTC))
        await owner.commit()
        return result
    finally:
        await owner.close()


async def beat_once(app: FastAPI, harness: Harness) -> None:
    """The workers that are up beat; a stale KAP poll stays stale; a waiting backup request is answered."""
    redis = app.state.redis
    down = {WORKER_OF[p] for p in harness.scenario.worker_down() if p in WORKER_OF}
    for component in WORKERS:
        if component in down:
            await redis.delete(hb_key(component))
        else:
            await beat(redis, component)
    if "ingest_stale" in harness.scenario.problems:
        await redis.set(LAST_POLL_KEY, (datetime.now(UTC) - STALE_POLL).isoformat(timespec="seconds"))
    elif "ingest_down" not in harness.scenario.problems:
        await note_poll(redis)
    await answer_backup(app, harness)


async def answer_backup(app: FastAPI, harness: Harness) -> None:
    """ops/backup-loop.sh: pick up a request, then finish it on the next look (a `manual` backup row, a new file)."""
    now = app.state.clock.now()
    async with app.state.pool.connection() as conn:
        cur = await conn.execute("SELECT requested_at, started_at, finished_at FROM ops.backup_request WHERE id = 1")
        row = await cur.fetchone()
        if row is None or row["requested_at"] is None or row["finished_at"] is not None:
            return
        if row["started_at"] is None:
            await conn.execute("UPDATE ops.backup_request SET started_at = %s WHERE id = 1", (now,))
            return
        await conn.execute(
            "INSERT INTO ops.job_runs (job, slot, trigger, started_at, finished_at, ok) "
            "VALUES ('backup', 'e2e', 'manual', %s, %s, true)",
            (row["started_at"], now),
        )
        await conn.execute("UPDATE ops.backup_request SET finished_at = %s, ok = true WHERE id = 1", (now,))
    write_backup_file(harness.backups, now)


async def workers(app: FastAPI, harness: Harness, stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await beat_once(app, harness)
        except Exception as exc:  # a test backend: say it and keep beating
            log.warning("harness workers: %s: %s", type(exc).__name__, exc)
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=TICK_S)


def harness_routes(harness: Harness) -> APIRouter:
    router = APIRouter(tags=["harness"])

    @router.post("/demo/reset", status_code=204)
    async def reset(request: Request, body: ResetBody | None = None) -> Response:
        app = request.app
        harness.scenario = (body or ResetBody()).scenario()
        harness.settings = settings_for(harness.base, harness.scenario, harness.backups)
        app.state.settings = harness.settings
        harness.outside.reset(ntfy_failing=harness.scenario.failing)
        await app.state.redis.flushdb()
        result = await seed_once(harness)
        app.state.clock.restart(result.started_at)
        fill_backups(harness.backups, harness.scenario, app.state.clock.now())
        await beat_once(app, harness)
        return Response(status_code=204)

    @router.post("/demo/tamper")
    async def tamper(body: TamperBody, actor: CurrentUser) -> dict[str, bool]:
        owner = await connect(_owner_url(harness.base))
        try:
            return {"tamper_on": await set_tamper(owner, body.on, int(DemoFixtures().meta["audit_tamper_pos"]))}
        finally:
            await owner.close()

    return router


def with_workers(app: FastAPI, harness: Harness) -> FastAPI:
    """After the app's own startup: a clean Redis, the fakes installed, the workers beating."""
    inner = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(started: FastAPI) -> AsyncIterator[None]:
        async with inner(started):
            started.state.settings = harness.settings
            await started.state.redis.flushdb()
            install(harness.outside, pool=lambda: started.state.pool, clock=started.state.clock.now)
            fill_backups(harness.backups, harness.scenario, started.state.clock.now())
            stop = asyncio.Event()
            task = asyncio.create_task(workers(started, harness, stop))
            try:
                yield
            finally:
                stop.set()
                await task

    app.router.lifespan_context = lifespan
    return app


def build_app(harness: Harness) -> FastAPI:
    app = create_test_app(harness.settings)
    app.dependency_overrides[settings_dep] = lambda: harness.settings
    app.include_router(harness_routes(harness), prefix=API_PREFIX)
    return with_workers(app, harness)


def main() -> None:
    parser = argparse.ArgumentParser(prog="tests.harness.serve")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    base = harness_settings()
    with tempfile.TemporaryDirectory(prefix="kaptan-e2e-backups-") as folder:
        backups = Path(folder)
        harness = Harness(base=base, backups=backups, settings=settings_for(base, Scenario(), backups))
        upgrade(base)
        run(seed_once(harness))
        run(uvicorn.Server(uvicorn.Config(build_app(harness), host=args.host, port=args.port)).serve())


if __name__ == "__main__":
    main()
