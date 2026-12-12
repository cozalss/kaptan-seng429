"""Quotes and database facts → the contract's documents (MarketQuote, heatmap sectors). Pure; JSON numbers out.

Turnover: crypto has the provider's 24-hour quote volume; for shares Yahoo gives none, so it is the day's volume ×
the last price (an estimate, close to the lira/dollar turnover the panel sorts "Hacim" by); indices have none.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from kaptan.markets.bist import Marks, Share
from kaptan.markets.catalog import Instrument
from kaptan.markets.models import Quote
from kaptan.markets.sessions import state_for

OTHER_SECTOR: Final = "Diğer"


def num(value: Decimal | None) -> float | None:
    return None if value is None else float(value)


def _turnover(inst: Instrument, q: Quote) -> Decimal | None:
    if q.turnover is not None:
        return q.turnover
    if inst.segment in ("bist", "abd") and q.volume is not None and q.price is not None:
        return q.volume * q.price
    return None


def _name(inst: Instrument, q: Quote | None, share: Share | None) -> str:
    if share is not None:
        return share.name
    if inst.name != inst.code or q is None or not q.name:
        return inst.name
    return q.name


def _market_cap(inst: Instrument, q: Quote | None, share: Share | None) -> Decimal | None:
    if share is not None and share.market_cap is not None:
        return share.market_cap
    if inst.segment in ("bist", "abd") and q is not None:
        return q.market_cap
    return None


def _numbers(inst: Instrument, q: Quote | None) -> dict[str, float | None]:
    if q is None:
        q = Quote(inst.symbol, None)
    return {
        "price": num(q.price),
        "change": num(q.change),
        "change_pct": num(q.change_pct),
        "day_high": num(q.day_high),
        "day_low": num(q.day_low),
        "volume": num(q.volume),
        "turnover": num(_turnover(inst, q)),
        "year_high": num(q.year_high),
        "year_low": num(q.year_low),
    }


def market_quote(
    inst: Instrument,
    q: Quote | None,
    *,
    now: datetime,
    watched: bool,
    share: Share | None = None,
    badges: list[dict[str, str]] | None = None,
    marks: Marks | None = None,
) -> dict[str, Any]:
    """One MarketQuote. `share`, `badges` and `marks` only mean something for a BIST share."""
    bist = inst.is_bist_share
    return {
        "segment": inst.segment,
        "code": inst.code,
        "name": _name(inst, q, share),
        "currency": inst.currency,
        **_numbers(inst, q),
        "market_cap": num(_market_cap(inst, q, share)),
        "as_of": None if q is None else q.as_of,
        "market_state": state_for(inst.session, now),
        "sector": share.sector if bist and share is not None else None,
        "badges": list(badges or []) if bist else [],
        "kaptan": marks.of(inst.code) if bist and marks is not None else None,
        "watched": watched,
    }


def heatmap_sectors(shares: Iterable[Share], quotes: Mapping[str, Quote]) -> list[dict[str, Any]]:
    """BIST shares with a known market cap grouped by sector ("Diğer" without one), biggest first.

    The market cap is the database's, else the provider's; `change_pct` is the day change (None when unknown).
    """
    groups: dict[str, list[dict[str, Any]]] = {}
    for share in shares:
        q = quotes.get(f"{share.code}.IS")
        mcap = share.market_cap if share.market_cap is not None else (None if q is None else q.market_cap)
        if mcap is None or mcap <= 0:
            continue
        item = {
            "code": share.code,
            "name": share.name,
            "market_cap": float(mcap),
            "change_pct": None if q is None else num(q.change_pct),
        }
        groups.setdefault(share.sector or OTHER_SECTOR, []).append(item)
    ranked = sorted(groups.items(), key=lambda g: (-sum(i["market_cap"] for i in g[1]), g[0]))
    return [
        {"name": name, "items": sorted(items, key=lambda i: (-i["market_cap"], i["code"]))} for name, items in ranked
    ]
