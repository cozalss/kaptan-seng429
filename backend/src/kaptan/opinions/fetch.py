"""The jobs' HTTP: the markets' `Net` (one request at a time per provider, 429 cool-down, the harness seam) plus a
minimum gap between two calls to the same site, so a daily run stays a slow, polite reader.

    İş Yatırım 2 s · hedeffiyat.com.tr 3 s · Yahoo 2 s

`open_fetcher(live=False)` without the harness fakes is None: nothing leaves the machine.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Mapping
from datetime import datetime
from typing import Final

from kaptan.markets.net import Net, ProviderError, open_client

GAPS_S: Final[dict[str, float]] = {"isyatirim": 2.0, "hedeffiyat": 3.0, "yahoo": 2.0}
Sleep = Callable[[float], Awaitable[None]]


class Fetcher:
    def __init__(
        self,
        net: Net,
        *,
        gaps: Mapping[str, float] = GAPS_S,
        sleep: Sleep = asyncio.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.net = net
        self._gaps = gaps
        self._sleep = sleep
        self._clock = clock
        self._last: dict[str, float] = {}

    async def pace(self, provider: str) -> None:
        """Wait until the provider's gap since its previous call has passed."""
        last = self._last.get(provider)
        if last is not None:
            wait = last + self._gaps.get(provider, 2.0) - self._clock()
            if wait > 0:
                await self._sleep(wait)
        self._last[provider] = self._clock()

    async def text(self, provider: str, url: str, params: Mapping[str, str] | None = None) -> str | None:
        """A page's text; None on 404; ProviderError on any other error status."""
        await self.pace(provider)
        response = await self.net.get(provider, url, params)
        if response.status_code == 404:
            return None
        if response.is_error:
            raise ProviderError(f"{provider}: HTTP {response.status_code}")
        return response.text

    async def aclose(self) -> None:
        await self.net.aclose()


def open_fetcher(*, live: bool, now: Callable[[], datetime]) -> Fetcher | None:
    client = open_client(live=live)
    return None if client is None else Fetcher(Net(client, now=now))
