"""Yahoo `quoteSummary`: the consensus (label counts, target spread) and, for US shares, the houses' upgrade and
downgrade history; Yahoo spark for the daily closes behind "o günkü fiyat".

    GET query2.finance.yahoo.com/v10/finance/quoteSummary/{SYM}?modules=recommendationTrend,financialData,
        upgradeDowngradeHistory&crumb=…

The cookie + crumb flow is `kaptan.markets.yahoo_quote.YahooQuotes` (one fresh pair and one retry on 401/403).
Pitfall: `financialCurrency` is the reporting currency; targets are in the trading currency (TRY for `.IS`), so the
segment decides the currency. BIST shares have no upgrade history on Yahoo. Only the last 24 months are kept.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final
from urllib.parse import quote
from zoneinfo import ZoneInfo

from kaptan.markets.net import ProviderError
from kaptan.markets.yahoo_quote import PROVIDER, REFUSED, YahooQuotes
from kaptan.markets.yahoo_spark import CHUNK, SPARK_URL
from kaptan.opinions.models import ConsensusRow, RawOpinion, Segment, label, money

SUMMARY_URL: Final = "https://query2.finance.yahoo.com/v10/finance/quoteSummary/{symbol}"
PAGE_URL: Final = "https://finance.yahoo.com/quote/{symbol}/analysis/"
US_MODULES: Final = "recommendationTrend,financialData,upgradeDowngradeHistory"
BIST_MODULES: Final = "recommendationTrend,financialData"
NEW_YORK: Final = ZoneInfo("America/New_York")
HISTORY_DAYS: Final = 730
#: Which day's close counts as "that day's": the last close on or before it, at most this many days earlier.
CLOSE_LOOKBACK_DAYS: Final = 6


def symbol_of(segment: Segment, code: str) -> str:
    return f"{code}.IS" if segment == "bist" else code


def _raw(value: Any) -> Any:
    return value.get("raw") if isinstance(value, dict) else value


def _result(payload: Any) -> dict[str, Any] | None:
    body = payload.get("quoteSummary") if isinstance(payload, dict) else None
    if not isinstance(body, dict):
        raise ProviderError("yahoo summary: unexpected response")
    results = body.get("result") or []
    return results[0] if results and isinstance(results[0], dict) else None


def _count(row: dict[str, Any], *keys: str) -> int:
    return sum(int(v) for v in (row.get(k) for k in keys) if isinstance(v, int) and not isinstance(v, bool) and v > 0)


def parse_consensus(payload: Any, segment: Segment, code: str, today: date) -> ConsensusRow | None:
    """financialData + the current month of recommendationTrend → one snapshot; None when Yahoo has nothing."""
    result = _result(payload)
    if result is None:
        return None
    fin = result.get("financialData") or {}
    months: list[dict[str, Any]] = (result.get("recommendationTrend") or {}).get("trend") or []
    trend: dict[str, Any] = next((t for t in months if isinstance(t, dict) and t.get("period") == "0m"), {})
    positive, neutral = _count(trend, "strongBuy", "buy"), _count(trend, "hold")
    negative = _count(trend, "sell", "strongSell")
    rated = positive + neutral + negative
    targets = [money(_raw(fin.get(k))) for k in ("targetLowPrice", "targetMeanPrice", "targetMedianPrice")]
    high = money(_raw(fin.get("targetHighPrice")))
    if rated == 0 and high is None:
        return None
    n = _raw(fin.get("numberOfAnalystOpinions"))
    return ConsensusRow(
        segment=segment,
        code=code,
        source="yahoo",
        as_of=today,
        n_opinions=rated or (int(n) if isinstance(n, int) else 0),
        positive=positive,
        neutral=neutral,
        negative=negative,
        target_low=targets[0],
        target_mean=targets[1],
        target_median=targets[2],
        target_high=high,
        url=PAGE_URL.format(symbol=quote(symbol_of(segment, code), safe="=-.")),
        price_at_fetch=money(_raw(fin.get("currentPrice"))),
    )


def _history_row(row: dict[str, Any], code: str, price: Decimal | None, since: date) -> RawOpinion | None:
    stamp, firm, grade = row.get("epochGradeDate"), label(row.get("firm"), 120), label(row.get("toGrade"))
    if not isinstance(stamp, int | float) or not firm or not grade:
        return None
    day = datetime.fromtimestamp(int(stamp), UTC).astimezone(NEW_YORK).date()
    if day < since:
        return None
    prior = label(row.get("fromGrade")) or None
    return RawOpinion(
        segment="abd",
        code=code,
        source="yahoo",
        institution=firm,
        rating_raw=grade,
        target=money(row.get("currentPriceTarget")),
        opinion_date=day,
        url=PAGE_URL.format(symbol=quote(code, safe="=-.")),
        prior_rating_raw=prior,
        prior_target=money(row.get("priorPriceTarget")),
        hint=label(row.get("action")).lower() or None,
        ref_price=price,
    )


def parse_history(payload: Any, code: str, today: date) -> list[RawOpinion]:
    """upgradeDowngradeHistory → the last 24 months' rows (a house's same-day duplicates kept once). Pure."""
    result = _result(payload)
    if result is None:
        return []
    price = money(_raw((result.get("financialData") or {}).get("currentPrice")))
    since = today - timedelta(days=HISTORY_DAYS)
    rows = (result.get("upgradeDowngradeHistory") or {}).get("history") or []
    out: dict[tuple[str, date, str], RawOpinion] = {}
    for row in rows:
        found = _history_row(row, code, price, since) if isinstance(row, dict) else None
        if found is not None:
            out.setdefault((found.institution, found.opinion_date, found.rating_raw), found)
    return list(out.values())


def parse_daily_closes(payload: Any) -> dict[str, dict[date, Decimal]]:
    """Spark (daily interval) → symbol → day → close. Pure."""
    body = payload.get("spark") if isinstance(payload, dict) else None
    if not isinstance(body, dict):
        raise ProviderError("yahoo spark: unexpected response")
    out: dict[str, dict[date, Decimal]] = {}
    for entry in body.get("result") or []:
        responses = entry.get("response") if isinstance(entry, dict) else None
        if not entry or not responses or not isinstance(responses[0], dict):
            continue
        stamps = responses[0].get("timestamp") or []
        closes = ((responses[0].get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
        days: dict[date, Decimal] = {}
        for ts, raw in zip(stamps, closes, strict=False):
            value = money(raw)
            if value is not None and isinstance(ts, int | float):
                days[datetime.fromtimestamp(int(ts), UTC).astimezone(NEW_YORK).date()] = value
        out[str(entry.get("symbol"))] = days
    return out


def close_on(closes: dict[date, Decimal], day: date) -> Decimal | None:
    """The close of `day`, else of the last trading day before it (within a week)."""
    for back in range(CLOSE_LOOKBACK_DAYS + 1):
        found = closes.get(day - timedelta(days=back))
        if found is not None:
            return found
    return None


Pace = Callable[[str], Awaitable[None]]


class YahooSummary(YahooQuotes):
    """quoteSummary and daily spark on the markets' Yahoo client (same cookie, same crumb rules), paced."""

    def __init__(self, *args: Any, pace: Pace, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._pace = pace

    async def summary(self, symbol: str, modules: str) -> Any:
        """The parsed answer; None for a symbol Yahoo does not know."""
        url = SUMMARY_URL.format(symbol=quote(symbol, safe="=-."))
        for _ in range(2):
            crumb = self._crumb or await self._new_crumb()
            await self._pace(PROVIDER)
            response = await self._net.get(PROVIDER, url, {"modules": modules, "crumb": crumb})
            if response.status_code in REFUSED:
                self._crumb = None
                continue
            if response.status_code == 404:
                return None
            if response.is_error:
                raise ProviderError(f"yahoo summary: HTTP {response.status_code}")
            try:
                return response.json()
            except ValueError as exc:
                raise ProviderError("yahoo summary: response is not JSON") from exc
        raise ProviderError("yahoo summary: refused after a fresh crumb")

    async def daily_closes(self, symbols: list[str]) -> dict[str, dict[date, Decimal]]:
        """Two years of daily closes, 20 symbols a call."""
        out: dict[str, dict[date, Decimal]] = {}
        for i in range(0, len(symbols), CHUNK):
            await self._pace(PROVIDER)
            params = {"symbols": ",".join(symbols[i : i + CHUNK]), "range": "2y", "interval": "1d"}
            payload = await self._net.get_json(PROVIDER, SPARK_URL, params)
            if payload is not None:
                out.update(parse_daily_closes(payload))
        return out
