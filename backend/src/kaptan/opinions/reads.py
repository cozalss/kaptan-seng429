"""What the page reads: the feed (newest first) and one share's opinions and consensus. Database only, no network.

Rows with a data-quality flag are never shown. "O günkü fiyat": the stored close (US, Yahoo) or KAPtan's own BIST
close of that day (core.prices_daily, İş Yatırım raw, the last session within a week before). Older than a year =
`old`. The summary sentence is built here from the fields (summary.py).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final, Literal

from kaptan.markets.catalog import find
from kaptan.opinions.models import CURRENCY, Segment
from kaptan.opinions.summary import summary_tr
from kaptan.prices.calendar import istanbul_date
from kaptan.reference._sql import Conn, fetch_all, fetch_one

ChangeFilter = Literal["all", "up", "down"]
OLD_AFTER: Final = timedelta(days=365)
DETAIL_LIMIT: Final = 200
_PRICE_ON_DATE: Final = """
COALESCE(o.price_on_date, (
  SELECT p.close FROM core.prices_daily p
   WHERE o.segment = 'bist' AND p.ticker = o.code AND p.source = 'isyatirim'
     AND p.d <= o.opinion_date AND p.d > o.opinion_date - 7
   ORDER BY p.d DESC LIMIT 1)) AS price_on_date
"""
_COLUMNS: Final = f"""
o.segment, o.code, COALESCE(i.name, ip.name) AS bist_name, o.source, o.institution, o.rating_raw, o.rating,
o.target, o.currency, o.opinion_date, o.prior_rating_raw, o.prior_target, o.change, o.url, {_PRICE_ON_DATE}
"""
_FROM: Final = """
FROM core.analyst_opinion o
LEFT JOIN core.issuers i ON o.segment = 'bist' AND i.ticker = o.code
LEFT JOIN core.issuer_profiles ip ON o.segment = 'bist' AND ip.ticker = o.code
"""
FEED_SQL: Final = f"""
SELECT {_COLUMNS} {_FROM}
 WHERE o.segment = %(segment)s AND o.dq_flag IS NULL AND (%(change)s::text IS NULL OR o.change = %(change)s)
 ORDER BY o.opinion_date DESC, o.id DESC LIMIT %(limit)s
"""
STOCK_SQL: Final = f"""
SELECT {_COLUMNS} {_FROM}
 WHERE o.segment = %(segment)s AND o.code = %(code)s AND o.dq_flag IS NULL
 ORDER BY o.opinion_date DESC, o.id DESC LIMIT %(limit)s
"""
UPDATED_SQL: Final = "SELECT max(last_seen_at) AS at FROM core.analyst_opinion WHERE segment = %s"
CONSENSUS_SQL: Final = """
SELECT DISTINCT ON (source) source, as_of, n_opinions, positive, neutral, negative, target_low,
       COALESCE(target_median, target_mean) AS target_mid, target_high, currency, price_at_fetch
  FROM core.analyst_consensus WHERE segment = %s AND code = %s
 ORDER BY source, as_of DESC
"""
NAME_SQL: Final = """
SELECT COALESCE(i.name, ip.name) AS name FROM (SELECT %(code)s::text AS code) c
LEFT JOIN core.issuers i ON i.ticker = c.code LEFT JOIN core.issuer_profiles ip ON ip.ticker = c.code
"""
BIST_CLOSE_SQL: Final = """
SELECT d, close FROM core.prices_daily WHERE ticker = %s AND source = 'isyatirim' ORDER BY d DESC LIMIT 1
"""


def _f(value: Decimal | None) -> float | None:
    return None if value is None else float(value)


def name_of(segment: Segment, code: str, bist_name: str | None) -> str:
    if segment == "bist":
        return bist_name or code
    entry = find("abd", code)
    return entry.name if entry is not None else code


def opinion_doc(r: dict[str, Any], today: date) -> dict[str, Any]:
    day: date = r["opinion_date"]
    summary = summary_tr(
        institution=r["institution"],
        rating=r["rating"],
        rating_raw=r["rating_raw"],
        target=r["target"],
        prior_rating_raw=r["prior_rating_raw"],
        prior_target=r["prior_target"],
        change=r["change"],
        currency=r["currency"],
        day=day,
        price_on_date=r["price_on_date"],
    )
    return {
        "segment": r["segment"],
        "code": r["code"],
        "name": name_of(r["segment"], r["code"], r["bist_name"]),
        "source": r["source"],
        "institution": r["institution"],
        "rating_raw": r["rating_raw"],
        "rating": r["rating"],
        "target": _f(r["target"]),
        "currency": r["currency"],
        "date": day,
        "price_on_date": _f(r["price_on_date"]),
        "prior_rating_raw": r["prior_rating_raw"],
        "prior_target": _f(r["prior_target"]),
        "change": r["change"],
        "url": r["url"],
        "old": today - day > OLD_AFTER,
        "summary_tr": summary,
    }


async def feed(conn: Conn, segment: Segment, change: ChangeFilter, limit: int, now: datetime) -> dict[str, Any]:
    params = {"segment": segment, "change": None if change == "all" else change, "limit": limit}
    rows = await fetch_all(conn, FEED_SQL, params)
    updated = await fetch_one(conn, UPDATED_SQL, (segment,))
    today = istanbul_date(now)
    return {"updated_at": updated["at"] if updated else None, "items": [opinion_doc(r, today) for r in rows]}


def consensus_doc(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "source": r["source"],
        "as_of": r["as_of"],
        "count": r["n_opinions"],
        "positive": r["positive"],
        "neutral": r["neutral"],
        "negative": r["negative"],
        "target_low": _f(r["target_low"]),
        "target_mid": _f(r["target_mid"]),
        "target_high": _f(r["target_high"]),
        "currency": r["currency"],
    }


async def _price(conn: Conn, segment: Segment, code: str, consensus: list[dict[str, Any]]) -> Decimal | None:
    """Today's price: the newest of KAPtan's BIST close and Yahoo's price at its last fetch."""
    candidates: list[tuple[date, Decimal]] = [
        (c["as_of"], c["price_at_fetch"]) for c in consensus if c["price_at_fetch"] is not None
    ]
    if segment == "bist":
        close = await fetch_one(conn, BIST_CLOSE_SQL, (code,))
        if close is not None:
            candidates.append((close["d"], close["close"]))
    return max(candidates, key=lambda x: x[0])[1] if candidates else None


async def stock(conn: Conn, segment: Segment, code: str, now: datetime) -> dict[str, Any]:
    """One share's opinions and the latest consensus of each source (empty lists when nobody covers it)."""
    rows = await fetch_all(conn, STOCK_SQL, {"segment": segment, "code": code, "limit": DETAIL_LIMIT})
    consensus = await fetch_all(conn, CONSENSUS_SQL, (segment, code))
    bist_name = None
    if segment == "bist":
        found = await fetch_one(conn, NAME_SQL, {"code": code})
        bist_name = found["name"] if found else None
    today = istanbul_date(now)
    return {
        "code": code,
        "name": name_of(segment, code, bist_name),
        "price": _f(await _price(conn, segment, code, consensus)),
        "currency": CURRENCY[segment],
        "consensus": [consensus_doc(c) for c in consensus],
        "opinions": [opinion_doc(r, today) for r in rows],
    }
