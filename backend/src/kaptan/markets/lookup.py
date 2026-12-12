"""Finding an instrument: from the catalog, the database (BIST shares) or the provider (any US symbol), and search.

Two steps, so no pooled connection is held while a provider is asked: `locate` (database and catalog only) and
`confirm` (provider only). A US symbol outside the catalog (or a BIST code not yet in the database) exists when Yahoo
quotes it; that answer is kept a minute (`singles`), a "not found" too, so a mistyped symbol does not hit Yahoo on
every request. A provider that cannot answer (down, refusing, too slow) is NOT a "not found": `confirm` raises 503
`provider_unavailable`. Anything on the watch list is known without asking anyone. Offline (no client) there is
nobody to ask, so an unknown symbol is a 404.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final

from kaptan.api.errors import ApiError
from kaptan.companies.search import rank_company, search_companies
from kaptan.db import DictConn
from kaptan.markets import watch, yahoo_search
from kaptan.markets.bist import Share, one_share
from kaptan.markets.catalog import CATALOG, Instrument, bist_share, find, instrument_for
from kaptan.markets.models import Quote, SearchHit
from kaptan.markets.runtime import Markets
from kaptan.markets.yahoo_search import BIST_EXCHANGE_TR
from kaptan.text.turkish import join_key

WAIT_S: Final = 4.0
SINGLE_MAX_AGE_S: Final = 60.0
SEARCH_MAX_AGE_S: Final = 24 * 3600.0
SEARCH_LIMIT: Final = 12
EXCHANGE_TR: Final = {"abd": "ABD borsası", "kripto": "Kripto", "doviz": "Döviz", "endeks": "Endeks"}
SEGMENT_ORDER: Final = {"endeks": 0, "doviz": 1, "kripto": 2, "abd": 3}
UNAVAILABLE: Final = "Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene."


@dataclass(frozen=True, slots=True)
class Found:
    inst: Instrument
    share: Share | None = None  # BIST shares known to the database
    single: Quote | None = None  # the provider's quote of a symbol outside the catalog and the database
    ask: bool = False  # known to nobody here: `confirm` asks the provider
    watched: bool = False  # on the watch list (known without asking; its quote comes from the feed)


def unavailable() -> ApiError:
    return ApiError(503, "provider_unavailable", UNAVAILABLE)


async def single_quote(m: Markets, inst: Instrument) -> Quote | None:
    """The provider's quote of one symbol (kept a minute, "not found" too); None when unknown or offline.

    503 `provider_unavailable` when the provider failed or was too slow and no earlier answer is kept.
    """
    if m.net is None:
        return None

    async def load() -> tuple[Quote | None]:
        return ((await m.feeds.yahoo([inst.symbol])).get(inst.symbol),)

    found = await m.singles.get(inst.symbol, SINGLE_MAX_AGE_S, load, wait_s=WAIT_S)
    if found is None:  # `load` never answers None: this is a failure or a timeout
        raise unavailable()
    return found[0]


async def locate(conn: DictConn, segment: str, code: str, now: datetime) -> Found | None:
    """What the catalog and the database know of `segment/code`; None when the code cannot be one (→ 404).

    No provider is asked here; `ask=True` means only the provider can say whether it exists.
    """
    entry = find(segment, code)
    if entry is not None:
        return Found(entry)
    if segment == "bist":
        share = await one_share(conn, code, now)
        if share is not None:
            return Found(bist_share(code, share.name), share)
    inst = instrument_for(segment, code)
    if inst is None:
        return None
    if await watch.is_watched(conn, segment, code):
        return Found(inst, watched=True)
    return Found(inst, ask=True)


def _poll_us(m: Markets, inst: Instrument) -> None:
    if inst.segment == "abd" and find("abd", inst.code) is None and m.feeds.add_us([inst.code]):
        m.hub.expire("abd")


async def confirm(m: Markets, found: Found) -> Found | None:
    """`found` when it needs no provider, else the provider's answer: None = unknown (→ 404), 503 = cannot tell.

    Call with no pooled connection held.
    """
    if found.watched:
        _poll_us(m, found.inst)
        return found
    if not found.ask:
        return found
    single = await single_quote(m, found.inst)
    if single is None or single.price is None:
        return None
    if found.inst.segment == "abd":
        m.feeds.add_us([found.inst.code])
    inst = instrument_for(found.inst.segment, found.inst.code, single.name) or found.inst
    return Found(inst, single=single)


def ranked_hits(q: str, shares: list[SearchHit]) -> list[SearchHit]:
    """BIST shares (from the database) and catalog entries matching `q`, best match first (Turkish letters folded);
    on a tie a BIST share comes first, then an exact name, then indices, rates, coins and US names. Pure."""
    key = join_key(q)
    pool = [(h, 0) for h in shares] + [
        (SearchHit(i.segment, i.code, i.name, EXCHANGE_TR[i.segment]), 1) for i in CATALOG
    ]
    scored = []
    for hit, source in pool:
        rank = rank_company(q, hit.code, hit.name)
        if rank is not None:
            order = SEGMENT_ORDER.get(hit.segment, -1)
            scored.append(((rank, source, join_key(hit.name) != key, order), hit))
    return [hit for _, hit in sorted(scored, key=lambda x: x[0])]


async def local_hits(conn: DictConn, q: str) -> list[SearchHit]:
    """BIST shares from the database and the catalog by match quality (no provider)."""
    query = q.strip()
    rows = await search_companies(conn, query)
    return ranked_hits(query, [SearchHit("bist", r["ticker"], r["name"], BIST_EXCHANGE_TR) for r in rows])


async def search(m: Markets, q: str, local: list[SearchHit]) -> list[SearchHit]:
    """`local` hits first, then Yahoo (any US share or fund); call with no pooled connection held."""
    query = q.strip()
    found = list(local)
    if m.net is not None and join_key(query):
        net = m.net

        async def load() -> list[SearchHit]:
            return await yahoo_search.search(net, query)

        found += await m.searches.get(join_key(query), SEARCH_MAX_AGE_S, load, wait_s=WAIT_S) or []
    unique: dict[tuple[str, str], SearchHit] = {}
    for hit in found:
        unique.setdefault((hit.segment, hit.code), hit)
    return list(unique.values())[:SEARCH_LIMIT]
