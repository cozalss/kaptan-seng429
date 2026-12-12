"""Yahoo v1 search: any US share or fund (and BIST codes Yahoo knows) by name or symbol, no crumb.

Only shares and ETFs on US exchanges (→ `abd`) and Borsa İstanbul (→ `bist`) are kept, plus the indices the
catalog has; futures, foreign listings and mutual funds are dropped.
"""

from __future__ import annotations

from typing import Any, Final

from kaptan.markets.catalog import find
from kaptan.markets.models import BIST_SHARE_RE, CODE_RE, SearchHit, text
from kaptan.markets.net import Net

PROVIDER: Final = "yahoo"
SEARCH_URL: Final = "https://query2.finance.yahoo.com/v1/finance/search"
US_EXCHANGES: Final = {
    "NMS": "Nasdaq", "NGM": "Nasdaq", "NCM": "Nasdaq", "NYQ": "NYSE", "ASE": "NYSE American", "PCX": "NYSE Arca",
    "BTS": "Cboe BZX",
}  # fmt: skip
BIST_EXCHANGE: Final = "IST"
BIST_EXCHANGE_TR: Final = "Borsa İstanbul"
INDEX_ALIASES: Final = {"^GSPC": "SPX", "^NDX": "NDX", "^DJI": "DJI", "XU100.IS": "XU100", "XU030.IS": "XU030"}
SHARE_TYPES: Final = frozenset({"EQUITY", "ETF"})
QUOTES_COUNT: Final = "10"


def _hit(row: dict[str, Any]) -> SearchHit | None:
    symbol, kind, exchange = str(row.get("symbol") or ""), row.get("quoteType"), row.get("exchange")
    name = text(row.get("longname")) or text(row.get("shortname"))
    if kind == "INDEX":
        alias = INDEX_ALIASES.get(symbol)
        entry = find("endeks", alias) if alias else None
        return None if entry is None else SearchHit("endeks", entry.code, entry.name, "Endeks")
    if kind not in SHARE_TYPES:
        return None
    if exchange == BIST_EXCHANGE and symbol.endswith(".IS"):
        code = symbol.removesuffix(".IS")
        return SearchHit("bist", code, name or code, BIST_EXCHANGE_TR) if BIST_SHARE_RE.fullmatch(code) else None
    if exchange in US_EXCHANGES and CODE_RE.fullmatch(symbol):
        return SearchHit("abd", symbol, name or symbol, US_EXCHANGES[str(exchange)])
    return None


def parse_search(payload: Any) -> list[SearchHit]:
    """Search JSON → hits in Yahoo's order. Pure."""
    rows = payload.get("quotes") if isinstance(payload, dict) else None
    hits = (_hit(r) for r in rows or [] if isinstance(r, dict))
    return [h for h in hits if h is not None]


async def search(net: Net, q: str) -> list[SearchHit]:
    params = {"q": q, "quotesCount": QUOTES_COUNT, "newsCount": "0", "listsCount": "0"}
    return parse_search(await net.get_json(PROVIDER, SEARCH_URL, params))
