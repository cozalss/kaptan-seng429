"""Binance public REST (keyless, `data-api.binance.vision`): crypto prices and their charts.

`ticker/24hr?symbols=[…]` gives the rolling 24-hour numbers of ~30 pairs in one call (weight 40 of 6000 a
minute); the day change of a coin is that rolling window, as everywhere in crypto. `klines` draws the charts and the
gold lines (PAXG pairs). An unknown pair makes the whole call answer 400: the catalog lists TRADING pairs only.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Final

from kaptan.markets.models import Point, Quote, Series, dec
from kaptan.markets.net import Net, ProviderError

PROVIDER: Final = "binance"
BASE_URL: Final = "https://data-api.binance.vision/api/v3"
MIN_KLINE_FIELDS: Final = 5


def _ms(value: Any) -> datetime | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return datetime.fromtimestamp(value / 1000, UTC)


def parse_tickers(payload: Any) -> dict[str, Quote]:
    """`ticker/24hr` list → pair → Quote; an error object raises. Pure."""
    if not isinstance(payload, list):
        raise ProviderError("binance ticker: unexpected response")
    out: dict[str, Quote] = {}
    for row in payload:
        if not isinstance(row, dict) or not row.get("symbol"):
            continue
        symbol = str(row["symbol"])
        out[symbol] = Quote(
            symbol=symbol,
            price=dec(row.get("lastPrice")),
            change=dec(row.get("priceChange")),
            change_pct=dec(row.get("priceChangePercent")),
            prev_close=dec(row.get("openPrice")),
            day_high=dec(row.get("highPrice")),
            day_low=dec(row.get("lowPrice")),
            volume=dec(row.get("volume")),
            turnover=dec(row.get("quoteVolume")),
            as_of=_ms(row.get("closeTime")),
            currency="USD",
        )
    return out


def parse_klines(payload: Any) -> Series:
    """`klines` rows `[open_time, open, high, low, close, …]` → close line at each bar's open time. Pure."""
    if not isinstance(payload, list):
        raise ProviderError("binance klines: unexpected response")
    points: list[Point] = []
    first_open = None
    for row in payload:
        if not isinstance(row, list) or len(row) < MIN_KLINE_FIELDS:
            continue
        t, close = _ms(row[0]), dec(row[4])
        if t is None or close is None or close <= 0:
            continue
        if first_open is None:
            first_open = dec(row[1])
        points.append(Point(t, close))
    return Series(tuple(points), first_open)


async def fetch_tickers(net: Net, symbols: Sequence[str]) -> dict[str, Quote]:
    params = {"symbols": json.dumps(list(dict.fromkeys(symbols)), separators=(",", ":"))}
    return parse_tickers(await net.get_json(PROVIDER, f"{BASE_URL}/ticker/24hr", params))


async def fetch_klines(net: Net, symbol: str, interval: str, limit: int) -> Series:
    params = {"symbol": symbol, "interval": interval, "limit": str(limit)}
    return parse_klines(await net.get_json(PROVIDER, f"{BASE_URL}/klines", params))
