"""The outside world of the e2e harness (tests/harness/serve.py): Telegram, ntfy and the phone, all in-process.

The production code keeps its own HTTP calls; only the two client factories (`kaptan.telegram.botapi.http_client`,
`kaptan.alerts.channels.ntfy_client`) hand out an `httpx.AsyncClient` on a `MockTransport`, so no request leaves the
machine. The fake bot is `@kaptan_mock_bot` (the panel's test double uses the same name). The phone: when the
person presses "Bağla", the code in the returned link is sent back as `/start <code>` and the real poller
(`kaptan.telegram.runner.poll_once`) pairs the chat, as a phone tapping Start would.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Final
from urllib.parse import parse_qs, urlsplit

import httpx

from kaptan.alerts import channels
from kaptan.telegram import botapi, service
from kaptan.telegram.runner import poll_once

BOT_USERNAME: Final = "kaptan_mock_bot"
PHONE_CHAT_ID: Final = 424242
#: How long the phone takes to tap Start after the link appeared (the double pairs a moment later too).
TAP_AFTER_S: Final = 1.0


@dataclass(slots=True)
class Outside:
    """What the fakes answer. `ntfy_failing`: the next ntfy messages fail (the "failing" alert state)."""

    ntfy_failing: bool = False
    updates: list[dict[str, Any]] = field(default_factory=list)
    next_update_id: int = 1
    sent: list[dict[str, Any]] = field(default_factory=list)

    def reset(self, *, ntfy_failing: bool = False) -> None:
        self.ntfy_failing = ntfy_failing
        self.updates.clear()
        self.sent.clear()

    def push_start(self, code: str) -> None:
        chat = {"id": PHONE_CHAT_ID, "type": "private"}
        message = {"message_id": self.next_update_id, "chat": chat, "text": f"/start {code}"}
        self.updates.append({"update_id": self.next_update_id, "message": message})
        self.next_update_id += 1

    def telegram(self, request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        body = json.loads(request.content or b"{}")
        if method == "getMe":
            return _ok({"id": 1, "is_bot": True, "username": BOT_USERNAME})
        if method == "getUpdates":
            offset = int(body.get("offset") or 0)
            return _ok([u for u in self.updates if u["update_id"] >= offset])
        if method in ("sendMessage", "editMessageText", "editMessageReplyMarkup", "answerCallbackQuery"):
            self.sent.append({"method": method, **body})
            return _ok({"message_id": len(self.sent)})
        return httpx.Response(404, json={"ok": False, "description": "Not Found"})

    def ntfy(self, request: httpx.Request) -> httpx.Response:
        return httpx.Response(500 if self.ntfy_failing else 200, json={})


def _ok(result: Any) -> httpx.Response:
    return httpx.Response(200, json={"ok": True, "result": result})


def _client(handler: Callable[[httpx.Request], httpx.Response]) -> Callable[[], httpx.AsyncClient]:
    return lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=False)


def code_of(pair_link: str) -> str:
    return parse_qs(urlsplit(pair_link).query).get("start", [""])[0]


def install(outside: Outside, *, pool: Callable[[], Any], clock: Callable[[], datetime]) -> None:
    """Route every Telegram and ntfy call to the fakes; a started pairing is answered by the phone."""
    botapi.http_client = _client(outside.telegram)
    channels.ntfy_client = _client(outside.ntfy)
    real_start = service.start_pairing
    tasks: set[asyncio.Task[None]] = set()

    async def tap(token_state: Any) -> None:
        await asyncio.sleep(TAP_AFTER_S)
        token = await token_state()
        if token is not None:
            await poll_once(pool(), botapi.BotApi(token), clock, poll_s=0)

    async def start_pairing(conn: Any, settings: Any, actor_uid: str, now: datetime, **kw: Any) -> dict[str, str]:
        out = await real_start(conn, settings, actor_uid, now, **kw)
        outside.push_start(code_of(out["pair_link"]))

        async def token_state() -> str | None:
            from kaptan.telegram import link, store

            async with pool().connection() as c:
                state = await store.get_state(c)
                await c.rollback()
            return link.token_of(settings, state)

        task = asyncio.get_running_loop().create_task(tap(token_state))
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return out

    service.start_pairing = start_pairing
