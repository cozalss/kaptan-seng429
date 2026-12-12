"""One run of the opinion jobs on one connection: the scheduler's slots and the owner's manual `refresh` call this.

`PRICES_LIVE=false` (and no harness fakes) = nothing is fetched: the run says so and changes nothing.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from datetime import datetime
from typing import Any, Final, Literal

from kaptan.opinions.fetch import Fetcher, open_fetcher
from kaptan.opinions.jobs import run_bist, run_us
from kaptan.opinions.yahoo_consensus import YahooSummary
from kaptan.reference._sql import Conn

Market = Literal["bist", "abd"]
MARKETS: Final[tuple[Market, ...]] = ("bist", "abd")
OFFLINE: Final = {"skipped": "PRICES_LIVE=false: no outbound call"}


async def run_markets(conn: Conn, f: Fetcher, now: datetime, markets: Sequence[Market]) -> dict[str, Any]:
    ys = YahooSummary(f.net, now=lambda: now, pace=f.pace)
    out: dict[str, Any] = {}
    for market in markets:
        out[market] = await (run_bist(conn, f, ys, now) if market == "bist" else run_us(conn, ys, now))
    return out


async def refresh(
    conn: Conn,
    *,
    live: bool,
    now: datetime,
    markets: Sequence[Market] = MARKETS,
    fetcher: Callable[..., Fetcher | None] = open_fetcher,
) -> dict[str, Any]:
    """Run the given markets' jobs once; the caller commits (or rolls back)."""
    f = fetcher(live=live, now=lambda: now)
    if f is None:
        return dict(OFFLINE)
    try:
        return await run_markets(conn, f, now, markets)
    finally:
        await f.aclose()
