"""Yahoo v7 spark: no crumb, at most 20 symbols a call, answers NOT in request order (keyed by `symbol`).

Two uses: the row sparklines (the last session's 5-minute closes) and the quote fallback when v7 quote is refused
(its `meta` has price, previous close, day range, volume, 52-week range, name and market time).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Final

from kaptan.markets.models import Quote, dec, epoch_s, text
from kaptan.markets.net import Net, ProviderError

PROVIDER: Final = "yahoo"
SPARK_URL: Final = "https://query1.finance.yahoo.com/v7/finance/spark"
CHUNK: Final = 20
HUNDRED: Final = Decimal(100)
FINE: Final = Decimal("0.0001")


@dataclass(frozen=True, slots=True)
class SparkLine:
    quote: Quote
    closes: tuple[Decimal, ...]


def _quote(symbol: str, meta: dict[str, Any]) -> Quote:
    price = dec(meta.get("regularMarketPrice"))
    prev = dec(meta.get("previousClose")) or dec(meta.get("chartPreviousClose"))
    change = None if price is None or prev is None else price - prev
    pct = dec(meta.get("regularMarketChangePercent"))
    if pct is None and change is not None and prev:
        pct = (change / prev * HUNDRED).quantize(FINE)
    return Quote(
        symbol=symbol,
        price=price,
        change=change,
        change_pct=pct,
        prev_close=prev,
        day_high=dec(meta.get("regularMarketDayHigh")),
        day_low=dec(meta.get("regularMarketDayLow")),
        volume=dec(meta.get("regularMarketVolume")),
        year_high=dec(meta.get("fiftyTwoWeekHigh")),
        year_low=dec(meta.get("fiftyTwoWeekLow")),
        as_of=epoch_s(meta.get("regularMarketTime")),
        name=text(meta.get("longName")) or text(meta.get("shortName")),
        currency=text(meta.get("currency")),
    )


def _line(entry: dict[str, Any]) -> SparkLine | None:
    symbol = entry.get("symbol")
    responses = entry.get("response") or []
    if not symbol or not responses or not isinstance(responses[0], dict):
        return None
    body = responses[0]
    meta = body.get("meta") or {}
    quote_rows = (body.get("indicators") or {}).get("quote") or [{}]
    closes = tuple(c for c in (dec(v) for v in (quote_rows[0].get("close") or [])) if c is not None and c > 0)
    return SparkLine(_quote(str(symbol), meta), closes)


def parse_spark(payload: Any) -> dict[str, SparkLine]:
    """`{"spark": {"result": [...]}}` → symbol → line (symbols Yahoo does not know are left out). Pure."""
    body = payload.get("spark") if isinstance(payload, dict) else None
    if not isinstance(body, dict):
        raise ProviderError("yahoo spark: unexpected response")
    out: dict[str, SparkLine] = {}
    for entry in body.get("result") or []:
        line = _line(entry) if isinstance(entry, dict) else None
        if line is not None:
            out[line.quote.symbol] = line
    return out


async def fetch_spark(
    net: Net, symbols: Sequence[str], *, range_: str = "1d", interval: str = "5m"
) -> dict[str, SparkLine]:
    """All `symbols` in chunks of 20, one call after another."""
    unique = list(dict.fromkeys(symbols))
    out: dict[str, SparkLine] = {}
    for i in range(0, len(unique), CHUNK):
        params = {"symbols": ",".join(unique[i : i + CHUNK]), "range": range_, "interval": interval}
        payload = await net.get_json(PROVIDER, SPARK_URL, params)
        if payload is not None:
            out.update(parse_spark(payload))
    return out
