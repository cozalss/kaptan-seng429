"""Yahoo v8 chart for one stock, index or rate: closes over a range and the level before it.

`prices/yahoo.py` parses the same endpoint into daily bars for the database (adjusted, holidays dropped); the
markets page wants the plain close line at any interval plus `chartPreviousClose`, so it has this small parser.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Final
from urllib.parse import quote

from kaptan.markets.models import EMPTY_SERIES, Point, Series, dec
from kaptan.markets.net import Net, ProviderError

PROVIDER: Final = "yahoo"
CHART_URL: Final = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"


def parse_chart(payload: Any) -> Series:
    """Chart JSON → points with a positive close, oldest first; not found → empty. Pure."""
    if payload is None:
        return EMPTY_SERIES
    chart = payload.get("chart") if isinstance(payload, dict) else None
    if not isinstance(chart, dict):
        raise ProviderError("yahoo chart: unexpected response")
    results = chart.get("result") or []
    if not results or not isinstance(results[0], dict):
        return EMPTY_SERIES
    result = results[0]
    stamps = result.get("timestamp") or []
    closes = ((result.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    points = []
    for ts, raw in zip(stamps, closes, strict=False):
        value = dec(raw)
        if value is not None and value > 0 and isinstance(ts, int | float):
            points.append(Point(datetime.fromtimestamp(int(ts), UTC), value))
    meta = result.get("meta") or {}
    prev = dec(meta.get("chartPreviousClose")) or dec(meta.get("previousClose"))
    return Series(tuple(sorted(points, key=lambda p: p.t)), prev)


async def fetch_chart(net: Net, symbol: str, range_: str, interval: str) -> Series:
    url = CHART_URL.format(symbol=quote(symbol, safe="=-."))
    params = {"range": range_, "interval": interval, "includePrePost": "false"}
    return parse_chart(await net.get_json(PROVIDER, url, params))
