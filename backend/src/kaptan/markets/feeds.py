"""The four feeds the hub keeps (research-data.md §6): what each asks for, from whom, and how often.

| feed   | provider                                      | age limit                                   |
|--------|-----------------------------------------------|---------------------------------------------|
| bist   | Yahoo v7 quote, all listed shares + XU100/030 | 30 s open, 15 min closed                    |
| abd    | Yahoo v7 quote, ~50 names + indices + extras  | 15 s open, 60 s pre/post, 5 min closed      |
| kripto | Binance `ticker/24hr`, 30 pairs               | 5 s                                         |
| doviz  | Yahoo (rates, gold futures) + gold-api XAU    | 15 s while FX trades, 5 min closed          |

Yahoo quote falls back to v7 spark (20 symbols a call) when it fails. That fallback is budgeted so it stays polite:
each Yahoo feed asks at most `SPARK_BUDGET` chunks a round (bist 3, abd 2, doviz 1), the symbols asked longest ago
first (never-asked first, in list order, so indices lead), and while v7 quote RESTS (refused after a fresh crumb:
20 min) the three Yahoo feeds refresh no faster than every 60 s: at most 6 Yahoo calls a minute in steady state.
A rotated answer leaves known symbols out, so the hub serves those older quotes with `stale=true`.
Without a client (prices not live) every feed answers an empty map: no outbound call at all.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable, Mapping, Sequence
from datetime import datetime
from typing import Final

from kaptan.markets import binance
from kaptan.markets.catalog import CRYPTO, FX_YAHOO_SYMBOLS, GOLD_FUTURES, bist_share, feed_members, symbols
from kaptan.markets.gold import XAU_URL, gold_quotes, parse_xau
from kaptan.markets.hub import FeedSpec
from kaptan.markets.models import Quote
from kaptan.markets.net import Net, ProviderError
from kaptan.markets.sessions import bist_state, fx_state, us_state
from kaptan.markets.yahoo_quote import YahooQuotes
from kaptan.markets.yahoo_spark import CHUNK as SPARK_CHUNK
from kaptan.markets.yahoo_spark import fetch_spark

log = logging.getLogger("kaptan.markets")

#: Seconds a snapshot stays fresh, by market state.
BIST_OPEN_S: Final = 30.0
BIST_CLOSED_S: Final = 15 * 60.0
US_OPEN_S: Final = 15.0
US_EXTENDED_S: Final = 60.0
US_CLOSED_S: Final = 5 * 60.0
CRYPTO_S: Final = 5.0
FX_OPEN_S: Final = 15.0
FX_CLOSED_S: Final = 5 * 60.0
#: US symbols outside the catalog (watched or opened from search) the abd feed also asks for.
MAX_US_EXTRA: Final = 100
#: While v7 quote rests, a Yahoo feed refreshes no faster than this (its spark rounds).
SPARK_EVERY_S: Final = 60.0
#: Spark chunks (20 symbols) one fallback round of each feed may ask for: 6 calls a minute in all.
SPARK_BUDGET: Final[dict[str, int]] = {"bist": 3, "abd": 2, "doviz": 1}

AgeLimit = Callable[[datetime], float]


def bist_max_age(now: datetime) -> float:
    return BIST_OPEN_S if bist_state(now) == "open" else BIST_CLOSED_S


def us_max_age(now: datetime) -> float:
    state = us_state(now)
    return US_OPEN_S if state == "open" else US_EXTENDED_S if state in ("pre", "post") else US_CLOSED_S


def crypto_max_age(_now: datetime) -> float:
    return CRYPTO_S


def fx_max_age(now: datetime) -> float:
    return FX_OPEN_S if fx_state(now) == "open" else FX_CLOSED_S


class SparkRotation:
    """Which symbols one budgeted spark round asks for: the ones asked longest ago, never-asked first."""

    def __init__(self, chunks: int) -> None:
        self._size = chunks * SPARK_CHUNK
        self._asked: dict[str, int] = {}  # symbol → the round it was last answered in
        self._round = 0

    def pick(self, wanted: Sequence[str]) -> list[str]:
        unique = list(dict.fromkeys(wanted))
        keep = set(unique)
        self._asked = {s: r for s, r in self._asked.items() if s in keep}
        return sorted(unique, key=lambda s: self._asked.get(s, -1))[: self._size]  # stable: list order on ties

    def mark(self, asked: Iterable[str]) -> None:
        self._round += 1
        for symbol in asked:
            self._asked[symbol] = self._round


class Feeds:
    """The fetch functions of the hub's feeds; `net=None` = offline."""

    def __init__(self, net: Net | None, *, now: Callable[[], datetime]) -> None:
        self._net = net
        self._yahoo = None if net is None else YahooQuotes(net, now=now)
        self._bist_codes: tuple[str, ...] = ()
        self._us_extra: dict[str, None] = {}
        self._rotations = {feed: SparkRotation(chunks) for feed, chunks in SPARK_BUDGET.items()}

    @property
    def live(self) -> bool:
        return self._net is not None

    def set_bist_codes(self, codes: Iterable[str]) -> bool:
        """The listed shares (from the database) the next bist refresh asks for; True when the list changed."""
        new = tuple(dict.fromkeys(codes))
        changed = new != self._bist_codes
        self._bist_codes = new
        return changed

    def add_us(self, codes: Iterable[str]) -> bool:
        """US symbols outside the catalog to poll too (the oldest go beyond 100); True when one was new."""
        added = False
        for code in codes:
            added = added or code not in self._us_extra
            self._us_extra[code] = None
        while len(self._us_extra) > MAX_US_EXTRA:
            del self._us_extra[next(iter(self._us_extra))]
        return added

    @property
    def yahoo_resting(self) -> bool:
        """True while v7 quote is left alone (the Yahoo feeds then poll spark at most every 60 s)."""
        return self._yahoo is not None and self._yahoo.resting

    async def yahoo(self, wanted: list[str], *, feed: str | None = None) -> dict[str, Quote]:
        """Yahoo quotes by symbol: v7 quote, else v7 spark (for a feed: one budgeted round of its rotation)."""
        if self._yahoo is None or self._net is None or not wanted:
            return {}
        if not self._yahoo.resting:
            try:
                return await self._yahoo.fetch(wanted)
            except ProviderError as exc:
                log.warning("markets: yahoo quote failed (%s), using spark", exc)
        rotation = None if feed is None else self._rotations.get(feed)
        asked = wanted if rotation is None else rotation.pick(wanted)
        lines = await fetch_spark(self._net, asked)
        if rotation is not None:
            rotation.mark(asked)
        return {symbol: line.quote for symbol, line in lines.items()}

    def bist_symbols(self) -> list[str]:
        return symbols([*feed_members("bist"), *(bist_share(code, code) for code in self._bist_codes)])

    def abd_symbols(self) -> list[str]:
        return [*symbols(feed_members("abd")), *self._us_extra]

    async def bist(self) -> Mapping[str, Quote]:
        return await self.yahoo(self.bist_symbols(), feed="bist")

    async def abd(self) -> Mapping[str, Quote]:
        return await self.yahoo(self.abd_symbols(), feed="abd")

    async def kripto(self) -> Mapping[str, Quote]:
        if self._net is None:
            return {}
        return await binance.fetch_tickers(self._net, symbols(CRYPTO))

    async def _xau(self) -> Quote | None:
        assert self._net is not None
        try:
            return parse_xau(await self._net.get_json("gold", XAU_URL))
        except ProviderError as exc:
            log.warning("markets: gold spot failed: %s", exc)
            return None

    async def doviz(self) -> Mapping[str, Quote]:
        if self._net is None:
            return {}
        rates = await self.yahoo(list(FX_YAHOO_SYMBOLS), feed="doviz")
        gold = gold_quotes(await self._xau(), rates.get("TRY=X"), rates.get(GOLD_FUTURES))
        return {**rates, **gold}

    def _polite(self, limit: AgeLimit) -> AgeLimit:
        """A Yahoo feed's age limit, never under `SPARK_EVERY_S` while v7 quote rests."""

        def max_age(now: datetime) -> float:
            age = limit(now)
            return max(age, SPARK_EVERY_S) if self.yahoo_resting else age

        return max_age

    def specs(self) -> dict[str, FeedSpec]:
        return {
            "bist": FeedSpec(self.bist, self._polite(bist_max_age), expected=lambda: set(self.bist_symbols())),
            "abd": FeedSpec(self.abd, self._polite(us_max_age), expected=lambda: set(self.abd_symbols())),
            "kripto": FeedSpec(self.kripto, crypto_max_age),
            "doviz": FeedSpec(self.doviz, self._polite(fx_max_age)),
        }
