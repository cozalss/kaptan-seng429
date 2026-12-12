"""What the database knows about BIST shares for the markets page; nothing here calls out.

- Listed shares: `core.issuer_profiles` (İş Yatırım's list) ∪ `core.issuers`, name and sector as the company page
  reads them, market cap = the latest İş Yatırım close row's `mcap_try` (else the issuer snapshot's).
- Measures (tedbir rozetleri): the active SPK/VBTS/halt rows of `core.restricted_securities` (tedbir_sync keeps them).
- KAPtan's marks: a pending suggestion, today's KAP disclosures (noise left out, Istanbul day), shares held.
- Chart events: the share's KAP disclosures inside a chart's range (noise left out, at most 60).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final

from kaptan.db import DictConn
from kaptan.portfolio import ledger
from kaptan.prices.calendar import IST, istanbul_date
from kaptan.reference._sql import fetch_all

MCAP_LOOKBACK: Final = timedelta(days=45)
EVENT_LIMIT: Final = 60
EVENT_TYPES: Final = frozenset({"E1", "E2", "E3", "E4", "FILTER", "IGNORE"})
#: restriction kind → (badge kind, label), in the order a row shows them.
BADGES: Final = {
    "trading_halt": ("durdurma", "İşlem durdu"),
    "spk_tedbir": ("tedbir", "SPK tedbiri"),
    "vbts_brut_takas": ("brut_takas", "Brüt takas"),
    "vbts_tek_fiyat": ("tek_fiyat", "Tek fiyat"),
    "vbts_aciga_satis": ("aciga_satis_yasak", "Açığa satış yasak"),
    "vbts_kredili_islem": ("kredili_yasak", "Kredili alım yasak"),
}

SHARES_SQL: Final = """
SELECT t.ticker, coalesce(p.name, i.name, t.ticker) AS name,
       coalesce(nullif(p.sector, ''), nullif(i.sector, '')) AS sector,
       coalesce(m.mcap_try, i.mcap_try) AS mcap
  FROM (SELECT ticker FROM core.issuer_profiles UNION SELECT ticker FROM core.issuers) t
  LEFT JOIN core.issuer_profiles p ON p.ticker = t.ticker
  LEFT JOIN core.issuers i ON i.ticker = t.ticker
  LEFT JOIN LATERAL (
    SELECT pd.mcap_try FROM core.prices_daily pd
     WHERE pd.ticker = t.ticker AND pd.source = 'isyatirim' AND pd.price_basis = 'raw'
       AND pd.mcap_try IS NOT NULL AND pd.d >= %(since)s
     ORDER BY pd.d DESC LIMIT 1) m ON true
 WHERE t.ticker ~ '^[A-Z0-9]{3,6}$' AND (%(code)s::text IS NULL OR t.ticker = %(code)s)
 ORDER BY t.ticker
"""
BADGES_SQL: Final = """
SELECT ticker, array_agg(DISTINCT kind) AS kinds FROM core.restricted_securities
 WHERE kind = ANY(%(kinds)s::text[]) AND (expires_at IS NULL OR expires_at > %(now)s)
   AND (available_at IS NULL OR available_at <= %(now)s) AND (start_date IS NULL OR start_date <= %(today)s)
 GROUP BY ticker
"""
PENDING_SQL: Final = """
SELECT DISTINCT tp.ticker FROM trading.approvals a JOIN trading.trade_proposals tp USING (proposal_id)
 WHERE a.status = 'pending' AND a.expires_at > %(now)s
"""
KAP_TODAY_SQL: Final = """
SELECT c AS ticker, count(DISTINCT d.disclosure_index) AS n
  FROM core.disclosures d
 CROSS JOIN LATERAL unnest(array_append(coalesce(d.stock_codes, '{}'::text[]), d.primary_ticker)) c
 WHERE d.published_at >= %(start)s AND d.published_at <= %(now)s AND NOT d.is_noise AND c IS NOT NULL
 GROUP BY c
"""
EVENTS_SQL: Final = """
SELECT disclosure_index, published_at, subject, summary, classification->>'event_type' AS event_type
  FROM core.disclosures
 WHERE (primary_ticker = %(t)s OR %(t)s = ANY(stock_codes)) AND NOT is_noise
   AND published_at >= %(since)s AND published_at <= %(until)s
 ORDER BY published_at DESC, disclosure_index DESC LIMIT %(limit)s
"""


@dataclass(frozen=True, slots=True)
class Share:
    code: str
    name: str
    sector: str | None
    market_cap: Decimal | None


@dataclass(frozen=True, slots=True)
class Marks:
    pending: frozenset[str]
    kap_today: dict[str, int]
    held: frozenset[str]

    def of(self, code: str) -> dict[str, Any]:
        return {
            "pending_proposal": code in self.pending,
            "kap_today": self.kap_today.get(code, 0),
            "held": code in self.held,
        }


def _share(row: dict[str, Any]) -> Share:
    mcap = row["mcap"]
    return Share(row["ticker"], row["name"], row["sector"], None if mcap is None else Decimal(mcap))


async def listed_shares(conn: DictConn, now: datetime) -> dict[str, Share]:
    rows = await fetch_all(conn, SHARES_SQL, {"since": (now - MCAP_LOOKBACK).date(), "code": None})
    return {r["ticker"]: _share(r) for r in rows}


async def one_share(conn: DictConn, code: str, now: datetime) -> Share | None:
    rows = await fetch_all(conn, SHARES_SQL, {"since": (now - MCAP_LOOKBACK).date(), "code": code})
    return _share(rows[0]) if rows else None


def badge_list(kinds: list[str] | None) -> list[dict[str, str]]:
    """Restriction kinds → badges in display order (unknown kinds dropped). Pure."""
    present = set(kinds or ())
    return [{"kind": kind, "label_tr": label} for k, (kind, label) in BADGES.items() if k in present]


async def badges(conn: DictConn, now: datetime) -> dict[str, list[dict[str, str]]]:
    params = {"kinds": list(BADGES), "now": now, "today": istanbul_date(now)}
    return {r["ticker"]: badge_list(r["kinds"]) for r in await fetch_all(conn, BADGES_SQL, params)}


async def marks(conn: DictConn, now: datetime) -> Marks:
    start = datetime.combine(istanbul_date(now), time(0), IST)
    pending = frozenset(r["ticker"] for r in await fetch_all(conn, PENDING_SQL, {"now": now}))
    counts = {r["ticker"]: int(r["n"]) for r in await fetch_all(conn, KAP_TODAY_SQL, {"start": start, "now": now})}
    held = frozenset(s.ticker for s in await ledger.shares(conn, now))
    return Marks(pending, counts, held)


def event_of(row: dict[str, Any]) -> dict[str, Any]:
    """A disclosure row → a chart event (title = KAP's summary, else its subject). Pure."""
    etype = row["event_type"]
    return {
        "t": row["published_at"],
        "disclosure_index": int(row["disclosure_index"]),
        "title": (row["summary"] or "").strip() or row["subject"],
        "event_type": etype if etype in EVENT_TYPES else None,
    }


async def chart_events(conn: DictConn, code: str, since: datetime, until: datetime) -> list[dict[str, Any]]:
    """The share's disclosures in [since, until], oldest first (the newest 60 when there are more)."""
    params = {"t": code, "since": since, "until": until, "limit": EVENT_LIMIT}
    return [event_of(r) for r in reversed(await fetch_all(conn, EVENTS_SQL, params))]
