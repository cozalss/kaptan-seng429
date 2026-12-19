"""Recent real KAP notices a simulation can replay as they are (GET /simulation/recent, the panel's "KAP'tan getir").

A row qualifies only if POST /simulation/run would take it without a 422, so a click always starts cleanly:

- its subject is one the real feed hands to the agents (SUBJECTS) on a detail route (E1–E4, or `llm`: the Classifier
  reads it);
- its primary ticker is a company KAPtan knows (core.issuers); it is a real KAP row (not demo), not a cancellation;
- the pre-gate would let it through today (kaptan.agents.nodes.screen._veto_reasons, the same function, on the same
  facts: the universe, the watchlist, the restrictions): a notice that stops there before any agent reads it shows
  nothing of the system, so it is not offered;
- its Turkish text is 20–12,000 characters and reads like a notice (looks_like_a_notice).

The routes are taken in turn (the rarer ones first) so the list shows what the system reads, not eight buyback notices
in a row; the chosen rows are then shown newest first. Read only: nothing here writes.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Final

from kaptan.agents.context import Restriction
from kaptan.agents.nodes.screen import _veto_reasons
from kaptan.domain.schemas._base import iso_ms
from kaptan.ingest.subject_routes import DETAIL_ROUTES, route_for
from kaptan.simulation.check import looks_like_a_notice
from kaptan.simulation.run import SUBJECTS

DEFAULT_LIMIT: Final = 8
MAX_LIMIT: Final = 12
WINDOW: Final = timedelta(days=10)
#: How many newest candidates are read before choosing: enough for every route to show up on a quiet week.
SCAN: Final = 400
TEXT_MIN, TEXT_MAX = 20, 12_000
TITLE_MAX, COMPANY_MAX = 200, 120
#: Rarer routes first, so a busy buyback day cannot crowd out a new contract or a financial report.
ROUTE_TURN: Final = ("E3", "E4", "E2", "llm", "E1")

RECENT_SQL: Final = """
SELECT d.disclosure_index, d.primary_ticker AS ticker, i.name AS company_name, i.in_universe, d.subject,
       d.summary, d.published_at, btrim(t.body) AS body,
       EXISTS (SELECT 1 FROM core.watchlist w
                WHERE w.ticker = d.primary_ticker
                  AND NOT EXISTS (SELECT 1 FROM core.universe_overrides o
                                   WHERE o.ticker = w.ticker AND o.mode = 'exclude')) AS watched,
       coalesce((SELECT array_agg(r.kind ORDER BY r.added_at, r.id) FROM core.restricted_securities r
                  WHERE r.ticker = d.primary_ticker), '{}') AS restriction_kinds
  FROM core.disclosures d
  JOIN core.disclosure_texts t ON t.disclosure_index = d.disclosure_index AND t.lang = 'tr'
  JOIN core.issuers i ON i.ticker = d.primary_ticker
 WHERE d.published_at >= %(since)s
   AND d.published_at <= %(now)s
   AND NOT d.is_noise
   AND d.reason <> 'CANC'
   AND d.ingest_source <> 'demo'
   AND d.subject = ANY(%(subjects)s)
   AND char_length(btrim(t.body)) BETWEEN %(text_min)s AND %(text_max)s
 ORDER BY d.published_at DESC, d.disclosure_index DESC
 LIMIT %(scan)s
"""


@dataclass(frozen=True, slots=True)
class RecentNotice:
    """One real notice, in the shape POST /simulation/run takes, plus where it came from."""

    disclosure_index: int
    ticker: str
    company_name: str
    subject: str
    route: str
    title: str
    text: str
    published_at: datetime

    def as_json(self) -> dict[str, Any]:
        return {
            "disclosure_index": self.disclosure_index,
            "ticker": self.ticker,
            "company_name": self.company_name,
            "subject": self.subject,
            "route": self.route,
            "title": self.title,
            "text": self.text,
            "published_at": iso_ms(self.published_at),
        }


def _clip(value: str, most: int) -> str:
    value = " ".join(value.split())
    return value if len(value) <= most else value[: most - 1].rstrip() + "…"


def notice_of(row: Mapping[str, Any]) -> RecentNotice | None:
    """The row as a notice the simulation takes, or None when one of the run's own checks would refuse it."""
    subject = str(row["subject"])
    route = route_for(subject)
    text = str(row["body"] or "").strip()
    if subject not in SUBJECTS or route not in DETAIL_ROUTES:
        return None
    if not TEXT_MIN <= len(text) <= TEXT_MAX or not looks_like_a_notice(text):
        return None
    restrictions = tuple(Restriction(str(k), None) for k in row.get("restriction_kinds") or ())
    if _veto_reasons(restrictions, bool(row.get("in_universe")), bool(row.get("watched")), route) is not None:
        return None
    # The list shows only companies KAPtan follows (the universe or the owner's watchlist), even for E1/E2, which the
    # pre-gate would read anyway: a visitor should not meet a company the system does not follow.
    if not (row.get("in_universe") or row.get("watched")):
        return None
    title = _clip(str(row["summary"] or ""), TITLE_MAX)
    company = _clip(str(row["company_name"] or row["ticker"]), COMPANY_MAX)
    return RecentNotice(
        disclosure_index=int(row["disclosure_index"]),
        ticker=str(row["ticker"]),
        company_name=company if len(company) >= 2 else str(row["ticker"]),
        subject=subject,
        route=route,
        title=title if len(title) >= 3 else _clip(subject, TITLE_MAX),
        text=text,
        published_at=row["published_at"],
    )


def pick(notices: Iterable[RecentNotice], limit: int) -> list[RecentNotice]:
    """Up to `limit` notices, one route at a time in ROUTE_TURN order (newest of each first), shown newest first."""
    by_route: dict[str, list[RecentNotice]] = {}
    for n in notices:
        by_route.setdefault(n.route, []).append(n)
    queues = [by_route[r] for r in (*ROUTE_TURN, *sorted(set(by_route) - set(ROUTE_TURN))) if r in by_route]
    chosen: list[RecentNotice] = []
    while len(chosen) < limit and any(queues):
        for q in queues:
            if q and len(chosen) < limit:
                chosen.append(q.pop(0))
    return sorted(chosen, key=lambda n: (n.published_at, n.disclosure_index), reverse=True)


async def recent_notices(conn: Any, now: datetime, limit: int = DEFAULT_LIMIT) -> list[RecentNotice]:
    """The newest qualifying real notices of the last WINDOW, at most `limit` (1..MAX_LIMIT)."""
    params = {
        "since": now - WINDOW,
        "now": now,
        "subjects": list(SUBJECTS),
        "text_min": TEXT_MIN,
        "text_max": TEXT_MAX,
        "scan": SCAN,
    }
    async with conn.cursor() as cur:
        await cur.execute(RECENT_SQL, params)
        rows: Sequence[Mapping[str, Any]] = await cur.fetchall()
    notices = [n for n in (notice_of(r) for r in rows) if n is not None]
    return pick(notices, max(1, min(limit, MAX_LIMIT)))
