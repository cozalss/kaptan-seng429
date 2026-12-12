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
import zlib
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Final
from urllib.parse import parse_qs, urlsplit

import httpx

from kaptan.alerts import channels
from kaptan.markets import net as markets_net
from kaptan.markets.sessions import NEW_YORK, NYSE_EARLY_CLOSE, NYSE_HOLIDAYS, US_CLOSE, US_EARLY_CLOSE, US_OPEN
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
    install_opinions(clock)


# ── Piyasalar (kaptan.markets): Yahoo, Binance and gold-api answered in-process ──────────────────────────────────
#: Symbols starting with these are unknown to the fake providers (a mistyped symbol → 404 `not_found`); "YOK" is
#: Turkish for "there is none", the panel's test double's unknown code (YOKBU) too.
UNKNOWN_PREFIXES: Final = ("ZZ", "YOK")
#: How far back the fake looks for the last New York session (a long weekend plus a holiday fits).
US_LOOKBACK_DAYS: Final = 10
FAKE_FX: Final = {"TRY=X": 51.15, "EURTRY=X": 55.16, "GBPTRY=X": 66.10, "GC=F": 3743.7}
FAKE_POINTS: Final = 40
FAKE_STEP_S: Final = {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400, "1wk": 604800, "1w": 604800}
FAKE_SEARCH: Final = (
    {"symbol": "KRGUS", "shortname": "Koru Global Inc.", "exchange": "NMS", "quoteType": "EQUITY"},
    {"symbol": "KRGL=F", "shortname": "Koru Futures", "exchange": "CME", "quoteType": "FUTURE"},
)


def fake_level(symbol: str) -> float:
    """A stable made-up price for any symbol (the same every run)."""
    if symbol in FAKE_FX:
        return FAKE_FX[symbol]
    seed = zlib.crc32(symbol.encode())
    if symbol.startswith(("^", "XU")):
        return 1000.0 + seed % 9000
    return round(5.0 + (seed % 49500) / 100, 2)


def fake_change_pct(symbol: str) -> float:
    return round(((zlib.crc32(symbol[::-1].encode()) % 1000) - 500) / 100, 2)


def _yahoo_row(symbol: str, at: datetime) -> dict[str, Any]:
    price, pct = fake_level(symbol), fake_change_pct(symbol)
    prev = round(price / (1 + pct / 100), 4)
    return {
        "symbol": symbol,
        "currency": "TRY" if symbol.endswith((".IS", "TRY=X")) else "USD",
        "regularMarketPrice": price,
        "regularMarketChange": round(price - prev, 4),
        "regularMarketChangePercent": pct,
        "regularMarketPreviousClose": prev,
        "regularMarketDayHigh": round(price * 1.01, 4),
        "regularMarketDayLow": round(price * 0.99, 4),
        "regularMarketVolume": 1000 + zlib.crc32(symbol.encode()) % 900000,
        "regularMarketTime": int(at.timestamp()),
        "fiftyTwoWeekHigh": round(price * 1.3, 4),
        "fiftyTwoWeekLow": round(price * 0.7, 4),
        "marketCap": 1_000_000 * (1 + zlib.crc32(symbol.encode()) % 50000),
    }


def us_last_trade(now: datetime) -> datetime:
    """`now` while New York trades, else the last regular close: Yahoo's `regularMarketTime` outside the session."""
    local = now.astimezone(NEW_YORK)
    day = local.date()
    for _ in range(US_LOOKBACK_DAYS):
        if day.weekday() < 5 and day not in NYSE_HOLIDAYS and datetime.combine(day, US_OPEN, NEW_YORK) <= local:
            close = datetime.combine(day, US_EARLY_CLOSE if day in NYSE_EARLY_CLOSE else US_CLOSE, NEW_YORK)
            return min(local, close).astimezone(now.tzinfo)
        day -= timedelta(days=1)
    return now


def _closes(symbol: str, n: int) -> list[float]:
    price = fake_level(symbol)
    return [round(price * (1 + ((i * 7 + zlib.crc32(symbol.encode())) % 11 - 5) / 400), 4) for i in range(n)]


@dataclass(slots=True)
class FakeMarkets:
    """The market providers of the e2e harness: every answer is made up from the symbol and the harness clock."""

    clock: Callable[[], datetime]
    calls: list[str] = field(default_factory=list)

    def _known(self, symbols: list[str]) -> list[str]:
        return [s for s in symbols if s and not s.startswith(UNKNOWN_PREFIXES)]

    def _quote_time(self, symbol: str) -> datetime:
        """BIST 15 minutes late, FX and futures now, a US share or index at its last regular trade (as Yahoo)."""
        now = self.clock()
        if symbol.endswith(".IS"):
            return now - timedelta(minutes=15)
        if "=" in symbol:
            return now
        return us_last_trade(now)

    def yahoo(self, request: httpx.Request) -> httpx.Response:
        path, params = request.url.path, request.url.params
        if request.url.host == "fc.yahoo.com":
            return httpx.Response(404, headers={"Set-Cookie": "A3=d=fake; Domain=.yahoo.com; Path=/"})
        if path.endswith("/getcrumb"):
            return httpx.Response(200, text="fakeCrumb1")
        symbols = self._known(params.get("symbols", "").split(","))
        if path.endswith("/v7/finance/quote"):
            rows = [_yahoo_row(s, self._quote_time(s)) for s in symbols]
            return httpx.Response(200, json={"quoteResponse": {"result": rows, "error": None}})
        if path.endswith("/v7/finance/spark"):
            return httpx.Response(200, json={"spark": {"result": [self._spark(s) for s in reversed(symbols)]}})
        if "/v8/finance/chart/" in path:
            return self._chart(path.rsplit("/", 1)[-1], params.get("interval", "5m"))
        if path.endswith("/v1/finance/search"):
            return httpx.Response(200, json={"quotes": list(FAKE_SEARCH) if params.get("q") else []})
        return httpx.Response(404, json={})

    def _spark(self, symbol: str) -> dict[str, Any]:
        row = _yahoo_row(symbol, self._quote_time(symbol))
        meta = {**row, "previousClose": row["regularMarketPreviousClose"]}
        end = int(self._quote_time(symbol).timestamp())
        stamps = [end - (24 - i) * 300 for i in range(24)]
        body = {"meta": meta, "timestamp": stamps, "indicators": {"quote": [{"close": _closes(symbol, 24)}]}}
        return {"symbol": symbol, "response": [body]}

    def _chart(self, symbol: str, interval: str) -> httpx.Response:
        if symbol.startswith(UNKNOWN_PREFIXES):
            return httpx.Response(404, json={"chart": {"result": None, "error": {"code": "Not Found"}}})
        step = FAKE_STEP_S.get(interval, 300)
        end = int(self.clock().timestamp())
        stamps = [end - (FAKE_POINTS - i) * step for i in range(FAKE_POINTS)]
        meta = {"symbol": symbol, "chartPreviousClose": round(fake_level(symbol) * 0.99, 4)}
        result = {"meta": meta, "timestamp": stamps, "indicators": {"quote": [{"close": _closes(symbol, FAKE_POINTS)}]}}
        return httpx.Response(200, json={"chart": {"result": [result], "error": None}})

    def binance(self, request: httpx.Request) -> httpx.Response:
        params = request.url.params
        if request.url.path.endswith("/ticker/24hr"):
            pairs = self._known(json.loads(params.get("symbols", "[]")))
            return httpx.Response(200, json=[self._ticker(p) for p in pairs])
        step = FAKE_STEP_S.get(params.get("interval", "5m"), 300) * 1000
        end = int(self.clock().timestamp()) * 1000
        closes = _closes(params.get("symbol", ""), FAKE_POINTS)
        rows = [[end - (FAKE_POINTS - i) * step, str(c), str(c), str(c), str(c)] for i, c in enumerate(closes)]
        return httpx.Response(200, json=rows)

    def _ticker(self, pair: str) -> dict[str, Any]:
        price, pct = fake_level(pair), fake_change_pct(pair)
        return {
            "symbol": pair,
            "lastPrice": str(price),
            "priceChange": str(round(price * pct / 100, 6)),
            "priceChangePercent": str(pct),
            "openPrice": str(round(price / (1 + pct / 100), 6)),
            "highPrice": str(round(price * 1.02, 6)),
            "lowPrice": str(round(price * 0.98, 6)),
            "volume": "1234.5",
            "quoteVolume": str(round(price * 1234.5, 2)),
            "closeTime": int(self.clock().timestamp() * 1000),
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(f"{request.url.host}{request.url.path}")
        host = request.url.host
        if host.endswith("yahoo.com"):
            return self.yahoo(request)
        if host.endswith("binance.vision"):
            return self.binance(request)
        if host == "api.gold-api.com":
            return httpx.Response(200, json={"price": 3731.42, "updatedAt": self.clock().isoformat()})
        return httpx.Response(404, json={})


def install_markets(clock: Callable[[], datetime]) -> FakeMarkets:
    """Every markets provider call goes to `FakeMarkets` (kaptan.markets.net.fake_client): nothing leaves the PC."""
    fake = FakeMarkets(clock)
    markets_net.fake_client = lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    return fake


# ── Kurumlar ne diyor? (kaptan.opinions): İş Yatırım, hedeffiyat.com.tr and Yahoo quoteSummary, in-process ─────────
OPINION_PAGES: Final = Path(__file__).resolve().parents[1] / "fixtures" / "opinions"


def _opinion_page(name: str) -> str:
    return (OPINION_PAGES / name).read_text(encoding="utf-8")


@dataclass(slots=True)
class FakeOpinions:
    """The opinion sources of the e2e harness (synthetic pages, fictional houses); the rest goes to `FakeMarkets`."""

    markets: FakeMarkets
    calls: list[str] = field(default_factory=list)

    def _page(self, name: str) -> httpx.Response:
        return httpx.Response(200, text=_opinion_page(name), headers={"Content-Type": "text/html; charset=utf-8"})

    def __call__(self, request: httpx.Request) -> httpx.Response:
        host, path = request.url.host, request.url.path
        if host == "www.isyatirim.com.tr" and path.endswith("/takip-listesi.aspx"):
            self.calls.append(f"isyatirim:{request.url.params.get('sektor', '00')}")
            return self._page("isy_takip.html")
        if host == "www.hedeffiyat.com.tr":
            self.calls.append(f"hedeffiyat:{path}")
            if path == "/":
                return self._page("hf_home.html")
            return self._page("hf_share.html") if path.startswith("/senet/krgcl-") else httpx.Response(404)
        if "/v10/finance/quoteSummary/" in path:
            symbol = path.rsplit("/", 1)[-1]
            self.calls.append(f"yahoo:{symbol}")
            if symbol.startswith(UNKNOWN_PREFIXES):
                return httpx.Response(404, json={"quoteSummary": {"result": None, "error": {"code": "Not Found"}}})
            name = "y_summary_bist.json" if symbol.endswith(".IS") else "y_summary_us.json"
            return httpx.Response(200, json=json.loads(_opinion_page(name)))
        if path.endswith("/v7/finance/spark") and request.url.params.get("interval") == "1d":
            self.calls.append("yahoo:spark-1d")
            return httpx.Response(200, json=json.loads(_opinion_page("y_spark_daily.json")))
        return self.markets(request)


def install_opinions(clock: Callable[[], datetime]) -> FakeOpinions:
    """The markets fakes plus the opinion sources behind `kaptan.markets.net.fake_client` (the jobs use it too)."""
    fake = FakeOpinions(FakeMarkets(clock))
    markets_net.fake_client = lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    return fake
