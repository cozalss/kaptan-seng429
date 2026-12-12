"""Yahoo v7 quote: hundreds of symbols in one call (all of BIST in ~1.5 s), behind a cookie + crumb.

Crumb flow (research-data.md §6): `GET fc.yahoo.com` (answers 404 but sets the A3 cookie in the client) →
`GET /v1/test/getcrumb` with that cookie → `&crumb=` on every quote call. A 401/403 means the pair expired: one
fresh pair, one retry; a second refusal is a ProviderError and v7 quote then RESTS for 20 minutes (no call at all;
`fetch` fails at once and the feed uses its budgeted v7 spark fallback). A failed crumb is not asked for again for
five minutes (also `resting`).
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from datetime import datetime, timedelta
from typing import Any, Final

from kaptan.markets.models import Quote, dec, epoch_s, text
from kaptan.markets.net import Net, ProviderError

PROVIDER: Final = "yahoo"
COOKIE_URL: Final = "https://fc.yahoo.com/"
CRUMB_URL: Final = "https://query1.finance.yahoo.com/v1/test/getcrumb"
QUOTE_URL: Final = "https://query1.finance.yahoo.com/v7/finance/quote"
FIELDS: Final = ",".join(
    (
        "symbol", "currency", "longName", "shortName", "regularMarketPrice", "regularMarketChange",
        "regularMarketChangePercent", "regularMarketPreviousClose", "regularMarketDayHigh", "regularMarketDayLow",
        "regularMarketVolume", "regularMarketTime", "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "marketCap",
    )
)  # fmt: skip
CHUNK: Final = 700
CRUMB_RETRY: Final = timedelta(minutes=5)
#: How long v7 quote is left alone after it refused a fresh cookie + crumb (a consent wall does not go away soon).
QUOTE_REST: Final = timedelta(minutes=20)
CRUMB_MAX_LEN: Final = 64
REFUSED: Final = frozenset({401, 403})


def quote_of(row: dict[str, Any]) -> Quote:
    return Quote(
        symbol=str(row["symbol"]),
        price=dec(row.get("regularMarketPrice")),
        change=dec(row.get("regularMarketChange")),
        change_pct=dec(row.get("regularMarketChangePercent")),
        prev_close=dec(row.get("regularMarketPreviousClose")),
        day_high=dec(row.get("regularMarketDayHigh")),
        day_low=dec(row.get("regularMarketDayLow")),
        volume=dec(row.get("regularMarketVolume")),
        year_high=dec(row.get("fiftyTwoWeekHigh")),
        year_low=dec(row.get("fiftyTwoWeekLow")),
        market_cap=dec(row.get("marketCap")),
        as_of=epoch_s(row.get("regularMarketTime")),
        name=text(row.get("longName")) or text(row.get("shortName")),
        currency=text(row.get("currency")),
    )


def parse_quotes(payload: Any) -> dict[str, Quote]:
    """`{"quoteResponse": {"result": [...]}}` → symbol → Quote. Pure."""
    body = payload.get("quoteResponse") if isinstance(payload, dict) else None
    if not isinstance(body, dict):
        raise ProviderError("yahoo quote: unexpected response")
    rows = body.get("result") or []
    return {str(r["symbol"]): quote_of(r) for r in rows if isinstance(r, dict) and r.get("symbol")}


def _looks_like_crumb(value: str) -> bool:
    return 0 < len(value) <= CRUMB_MAX_LEN and not any(c in value for c in "<> {}\n")


class YahooQuotes:
    """The crumb lives as long as this object (one per hub); the cookie lives in the hub's HTTP client."""

    def __init__(self, net: Net, *, now: Callable[[], datetime]) -> None:
        self._net = net
        self._now = now
        self._crumb: str | None = None
        self._failed_at: datetime | None = None
        self._rest_until: datetime | None = None

    @property
    def resting(self) -> bool:
        """True while v7 quote is not tried at all (refused after a fresh crumb, or the crumb itself failed)."""
        now = self._now()
        refused = self._rest_until is not None and now < self._rest_until
        no_crumb = self._failed_at is not None and now - self._failed_at < CRUMB_RETRY
        return refused or no_crumb

    async def _new_crumb(self) -> str:
        if self._failed_at is not None and self._now() - self._failed_at < CRUMB_RETRY:
            raise ProviderError("yahoo crumb: waiting before the next try")
        try:
            await self._net.get(PROVIDER, COOKIE_URL)  # 404 with the cookie is the normal answer
            response = await self._net.get(PROVIDER, CRUMB_URL)
            crumb = response.text.strip()
            if response.status_code != 200 or not _looks_like_crumb(crumb):
                raise ProviderError(f"yahoo crumb: HTTP {response.status_code}")
        except ProviderError:
            self._failed_at = self._now()
            raise
        self._crumb, self._failed_at = crumb, None
        return crumb

    async def _chunk(self, chunk: Sequence[str]) -> dict[str, Quote]:
        for _ in range(2):
            crumb = self._crumb or await self._new_crumb()
            params = {"symbols": ",".join(chunk), "crumb": crumb, "fields": FIELDS}
            response = await self._net.get(PROVIDER, QUOTE_URL, params)
            if response.status_code in REFUSED:
                self._crumb = None  # expired: a fresh cookie + crumb, then one more try
                continue
            if response.is_error:
                raise ProviderError(f"yahoo quote: HTTP {response.status_code}")
            try:
                return parse_quotes(response.json())
            except ValueError as exc:
                raise ProviderError("yahoo quote: response is not JSON") from exc
        self._rest_until = self._now() + QUOTE_REST
        raise ProviderError("yahoo quote: refused after a fresh crumb")

    async def fetch(self, symbols: Sequence[str]) -> dict[str, Quote]:
        """Quotes by symbol; ProviderError when Yahoo fails, or at once (no call) while v7 quote rests."""
        if self._rest_until is not None and self._now() < self._rest_until:
            raise ProviderError("yahoo quote: resting after a refusal")
        out: dict[str, Quote] = {}
        unique = list(dict.fromkeys(symbols))
        for i in range(0, len(unique), CHUNK):
            out.update(await self._chunk(unique[i : i + CHUNK]))
        return out
