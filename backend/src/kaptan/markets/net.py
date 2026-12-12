"""The markets' HTTP: one long-lived client (Yahoo's cookie lives in it), one request at a time per provider.

A 429 (or Binance's 418) cools that provider down: 60 s, doubling with each refusal in a row up to 30 min, or
longer when `Retry-After` asks; a success resets it. Until then its calls fail at once and the hub serves the older
snapshot. Nothing is retried here; the next poll is the retry. Redirects are not followed; bodies are capped.

`fake_client` is the seam of tests/harness/outside.py: when it is set, every markets call goes to its in-process
fakes. Otherwise `PRICES_LIVE=false` means no client at all, so nothing leaves the machine.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Mapping
from datetime import datetime, timedelta
from typing import Any, Final

import httpx

from kaptan.prices.http import USER_AGENT

TIMEOUT_S: Final = 10.0
CONNECT_TIMEOUT_S: Final = 5.0
#: The first wait after a 429/418; each refusal in a row doubles it, up to `MAX_BACKOFF_S`; a success resets it.
BASE_BACKOFF_S: Final = 60.0
MAX_BACKOFF_S: Final = 30 * 60.0
#: A longer `Retry-After` is honoured (Binance's 418 ban can run for days), up to this sanity bound.
MAX_RETRY_AFTER_S: Final = 3 * 24 * 3600.0
#: Statuses that mean "you are asking too often": 429, and Binance's 418 (an IP ban after ignored 429s).
TOO_OFTEN: Final = frozenset({429, 418})
#: The largest body read (after decompression); the biggest real answer (all of BIST in v7 quote) is ~1 MB.
MAX_BODY_BYTES = 8 * 1024 * 1024
DROPPED_HEADERS: Final = frozenset({"content-encoding", "content-length", "transfer-encoding"})

#: Set only by the test harness (an `httpx.AsyncClient` on a `MockTransport`); production never changes it.
fake_client: Callable[[], httpx.AsyncClient] | None = None


class ProviderError(RuntimeError):
    """A provider did not answer usefully (network, status, shape). Safe to log: no secrets, no bodies."""


def real_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=httpx.Timeout(TIMEOUT_S, connect=CONNECT_TIMEOUT_S),
        headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/plain, */*"},
        follow_redirects=False,
    )


def open_client(*, live: bool) -> httpx.AsyncClient | None:
    """The harness fakes when installed; else a real client when prices are live; else none (offline)."""
    if fake_client is not None:
        return fake_client()
    return real_client() if live else None


def backoff_s(refusals: int, retry_after: str | None) -> float:
    """The wait after the `refusals`-th 429/418 in a row: 60 s doubling up to 30 min, or a longer Retry-After. Pure."""
    backoff = min(BASE_BACKOFF_S * 2.0 ** max(refusals - 1, 0), MAX_BACKOFF_S)
    header = (retry_after or "").strip()
    asked = min(float(header), MAX_RETRY_AFTER_S) if header.isdigit() else 0.0
    return max(backoff, asked)


async def _read_capped(response: httpx.Response, provider: str) -> bytes:
    length = response.headers.get("Content-Length", "")
    if length.isdigit() and int(length) > MAX_BODY_BYTES:
        raise ProviderError(f"{provider}: response too large")
    chunks: list[bytes] = []
    size = 0
    async for chunk in response.aiter_bytes():
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise ProviderError(f"{provider}: response too large")
        chunks.append(chunk)
    return b"".join(chunks)


class Net:
    """GETs for the providers ("yahoo", "binance", "gold"); each provider is serialised by its own lock.

    Redirects are never followed (every provider URL is fixed) and bodies are read up to `MAX_BODY_BYTES`.
    """

    def __init__(self, client: httpx.AsyncClient, *, now: Callable[[], datetime]) -> None:
        self._client = client
        self._now = now
        self._locks: dict[str, asyncio.Lock] = {}
        self._cool_until: dict[str, datetime] = {}
        self._refusals: dict[str, int] = {}
        self.requests = 0

    def cool_until(self, provider: str) -> datetime | None:
        """Until when `provider` is left alone (None: it may be asked now)."""
        until = self._cool_until.get(provider)
        return until if until is not None and self._now() < until else None

    async def _send(self, provider: str, url: str, params: Mapping[str, str] | None) -> httpx.Response:
        request = self._client.build_request("GET", url, params=params)
        try:
            response = await self._client.send(request, stream=True, follow_redirects=False)
            try:
                body = await _read_capped(response, provider)
            finally:
                await response.aclose()
        except httpx.HTTPError as exc:
            raise ProviderError(f"{provider}: {type(exc).__name__}") from exc
        headers = [(k, v) for k, v in response.headers.multi_items() if k.lower() not in DROPPED_HEADERS]
        return httpx.Response(response.status_code, headers=headers, content=body, request=request)

    async def get(self, provider: str, url: str, params: Mapping[str, str] | None = None) -> httpx.Response:
        """The response whatever its status (the caller judges it); ProviderError on network trouble or a 429/418."""
        async with self._locks.setdefault(provider, asyncio.Lock()):
            if self.cool_until(provider) is not None:
                raise ProviderError(f"{provider}: cooling down after a 429")
            self.requests += 1
            response = await self._send(provider, url, params)
            if response.status_code in TOO_OFTEN:
                refusals = self._refusals.get(provider, 0) + 1
                self._refusals[provider] = refusals
                wait = backoff_s(refusals, response.headers.get("Retry-After"))
                self._cool_until[provider] = self._now() + timedelta(seconds=wait)
                raise ProviderError(f"{provider}: HTTP {response.status_code}")
            self._refusals.pop(provider, None)
            return response

    async def get_json(self, provider: str, url: str, params: Mapping[str, str] | None = None) -> Any:
        """Parsed JSON; None on 404 (an unknown symbol); ProviderError on any other error status or bad JSON."""
        response = await self.get(provider, url, params)
        if response.status_code == httpx.codes.NOT_FOUND:
            return None
        if response.status_code >= httpx.codes.MULTIPLE_CHOICES:  # an error, or a redirect we do not follow
            raise ProviderError(f"{provider}: HTTP {response.status_code}")
        try:
            return response.json()
        except ValueError as exc:
            raise ProviderError(f"{provider}: response is not JSON") from exc

    async def aclose(self) -> None:
        await self._client.aclose()
