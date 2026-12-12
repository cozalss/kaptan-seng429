"""One `Markets` per app: the hub, its feeds and the caches, made on the first markets request, closed at shutdown.

Made lazily so it sees the app's settings and clock as they are once the app has started (the e2e harness swaps
both, and installs its fake providers, after startup). `PRICES_LIVE=false` without the harness fakes = offline.

The hub is PER PROCESS: its snapshots, pollers, Yahoo crumb, 429 backoff and spark budget live in this process's
memory. The app is meant to run as ONE uvicorn worker (the person's PC); N workers would make N times the provider
calls and could break the politeness budget (feeds.py).

`markets_of` must be called on the event loop (the router's dependency is async): it has no await between its
check and its set, so concurrent first requests cannot build two hubs, and nothing it builds can leak unclosed.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from kaptan.markets.cache import TtlCache
from kaptan.markets.charts import Sparks
from kaptan.markets.feeds import Feeds
from kaptan.markets.hub import MarketHub
from kaptan.markets.models import Quote, SearchHit, Series
from kaptan.markets.net import Net, open_client

STATE_KEY: Final = "markets"


@dataclass(slots=True)
class Markets:
    hub: MarketHub
    feeds: Feeds
    net: Net | None
    now: Callable[[], datetime]
    charts: TtlCache[Series]
    sparks: Sparks
    searches: TtlCache[list[SearchHit]]
    singles: TtlCache[tuple[Quote | None]]

    async def aclose(self) -> None:
        await self.hub.aclose()
        await self.sparks.aclose()
        for cache in (self.charts, self.searches, self.singles):
            await cache.aclose()
        if self.net is not None:
            await self.net.aclose()


def build_markets(*, live: bool, now: Callable[[], datetime]) -> Markets:
    client = open_client(live=live)
    net = None if client is None else Net(client, now=now)
    feeds = Feeds(net, now=now)
    spark_cache: TtlCache[tuple[Decimal, ...]] = TtlCache(now=now)
    return Markets(
        hub=MarketHub(feeds.specs(), now=now),
        feeds=feeds,
        net=net,
        now=now,
        charts=TtlCache(now=now),
        sparks=Sparks(net, spark_cache),
        searches=TtlCache(now=now),
        singles=TtlCache(now=now),
    )


def markets_of(app: FastAPI) -> Markets:
    found: Markets | None = getattr(app.state, STATE_KEY, None)
    if found is None:
        state = app.state
        found = build_markets(live=bool(state.settings.prices_live), now=lambda: state.clock.now())
        setattr(app.state, STATE_KEY, found)
    return found


@asynccontextmanager
async def lifespan(app: Any) -> AsyncIterator[None]:
    """The markets router's lifespan: nothing at start (made lazily), everything closed at shutdown."""
    try:
        yield
    finally:
        found: Markets | None = getattr(app.state, STATE_KEY, None)
        if found is not None:
            setattr(app.state, STATE_KEY, None)
            await found.aclose()
