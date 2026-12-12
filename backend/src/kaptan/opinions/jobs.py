"""The two daily runs: BIST at 19:30 on trading days (after the close), US at 07:30 Tuesday–Saturday.

    BIST: İş Yatırım (6 pages) → hedeffiyat.com.tr (home + share pages of watched/held shares with a new entry,
          ≤ 60) → Yahoo consensus for the covered, watched and held shares (`.IS`, ≤ 120)
    US:   Yahoo quoteSummary per curated or watched symbol (≤ 120) → daily closes for the new rows' "o günkü fiyat"

One failing source does not stop the others (its error class goes into the summary); when every source of a run
fails the run fails. The caller commits.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from kaptan.markets.catalog import US_STOCKS
from kaptan.markets.net import ProviderError
from kaptan.opinions import hedeffiyat as hf
from kaptan.opinions import isyatirim_takip as isy
from kaptan.opinions.fetch import Fetcher
from kaptan.opinions.models import BIST_CODE_RE, US_CODE_RE, ConsensusRow, OpinionRow, RawOpinion, Segment
from kaptan.opinions.normalise import content_hash, normalise
from kaptan.opinions.store import (
    covered_bist,
    fill_priors,
    hedeffiyat_state,
    known_hashes,
    mine_bist,
    save_consensus,
    save_opinions,
    watched_us,
)
from kaptan.opinions.yahoo_consensus import (
    BIST_MODULES,
    US_MODULES,
    YahooSummary,
    close_on,
    parse_consensus,
    parse_history,
    symbol_of,
)
from kaptan.prices.calendar import istanbul_date
from kaptan.reference._sql import Conn, fetch_all

log = logging.getLogger("kaptan.opinions")

MAX_HF_PAGES: Final = 60
MAX_YAHOO: Final = 120
MAX_FAILS: Final = 5
HF_RECHECK_DAYS: Final = 7
NO_ANALYSTS: Final = frozenset({"SPY", "QQQ"})  # funds: nobody rates them
CLOSES_SQL: Final = """
SELECT DISTINCT ON (ticker) ticker, close FROM core.prices_daily
 WHERE ticker = ANY(%s) AND source = 'isyatirim' ORDER BY ticker, d DESC
"""


def _why(exc: Exception) -> str:
    return f"{type(exc).__name__}: {str(exc)[:120]}"


def _flagged(rows: Iterable[OpinionRow]) -> int:
    return sum(1 for r in rows if r.dq_flag is not None)


async def _store(conn: Conn, rows: list[OpinionRow], now: datetime) -> dict[str, int]:
    if not rows:
        return {"rows": 0, "new": 0, "flagged": 0}
    first = rows[0].raw
    filled = await fill_priors(conn, first.segment, first.source, rows)
    return {"rows": len(filled), "new": await save_opinions(conn, filled, now), "flagged": _flagged(filled)}


async def run_isyatirim(conn: Conn, f: Fetcher, now: datetime, today: date) -> dict[str, Any]:
    by_code: dict[str, RawOpinion] = {}
    failed = 0
    for sector in isy.SECTORS:
        try:
            page = await f.text(isy.PROVIDER, isy.LIST_URL, isy.sector_params(sector))
        except ProviderError as exc:
            log.warning("isyatirim takip %s: %s", sector, _why(exc))
            failed += 1
            continue
        for raw in isy.parse_takip(page or ""):
            by_code.setdefault(raw.code, raw)
    if not by_code:
        raise ProviderError("isyatirim takip: no rows (unreachable or the layout changed)")
    out = await _store(conn, [normalise(r, today) for r in by_code.values()], now)
    return {**out, "pages_failed": failed}


async def _latest_closes(conn: Conn, codes: list[str]) -> dict[str, Decimal]:
    return {str(r["ticker"]): r["close"] for r in await fetch_all(conn, CLOSES_SQL, (codes,))}


def _hf_due(code: str, checked: dict[str, date], urls: set[str], recent: dict[str, int], today: date) -> bool:
    """A share page is read when never read, when the home page shows a new entry for it, or after a week."""
    last = checked.get(code)
    if last is None or today - last >= timedelta(days=HF_RECHECK_DAYS):
        return True
    entry = recent.get(code)
    return entry is not None and not any(u.endswith(f"-{entry}") for u in urls)


async def run_hedeffiyat(conn: Conn, f: Fetcher, now: datetime, today: date, wanted: list[str]) -> dict[str, Any]:
    if not wanted:
        return {"pages": 0, "rows": 0, "new": 0, "flagged": 0}
    home = await f.text(hf.PROVIDER, hf.HOME_URL)
    if not home:
        raise ProviderError("hedeffiyat: empty home page")
    paths, recent = hf.directory(home), hf.recent_entries(home)
    checked, urls = await hedeffiyat_state(conn, wanted)
    closes = await _latest_closes(conn, wanted)
    due = [c for c in wanted if c in paths and _hf_due(c, checked, urls, recent, today)][:MAX_HF_PAGES]
    rows: list[OpinionRow] = []
    consensus: list[ConsensusRow] = []
    for code in due:
        url = f"{hf.BASE}{paths[code]}"
        page = await f.text(hf.PROVIDER, url)
        if page is None:
            continue
        raws = [replace(r, ref_price=closes.get(code)) for r in hf.parse_share(page, code)]
        rows += [normalise(r, today) for r in raws]
        found = hf.parse_consensus(page, code, url, today)
        consensus += [found] if found is not None else []
    out = await _store(conn, rows, now)
    await save_consensus(conn, consensus, now)
    return {**out, "pages": len(due), "unmapped": len([c for c in wanted if c not in paths])}


async def _summaries(ys: YahooSummary, segment: Segment, codes: list[str], modules: str) -> dict[str, Any]:
    """code → parsed quoteSummary; unknown codes are left out and one failure does not stop the rest, but a Yahoo
    that refuses MAX_FAILS calls in a row (or every call) fails the part."""
    out: dict[str, Any] = {}
    failed = in_a_row = 0
    for code in codes[:MAX_YAHOO]:
        try:
            payload = await ys.summary(symbol_of(segment, code), modules)
        except ProviderError as exc:
            log.warning("yahoo summary %s: %s", code, _why(exc))
            failed, in_a_row = failed + 1, in_a_row + 1
            if in_a_row >= MAX_FAILS:
                raise ProviderError(f"yahoo: {in_a_row} refusals in a row") from exc
            continue
        in_a_row = 0
        if payload is not None:
            out[code] = payload
    if failed and not out:
        raise ProviderError(f"yahoo: all {failed} calls failed")
    return out


async def run_yahoo_bist(conn: Conn, ys: YahooSummary, now: datetime, today: date, codes: list[str]) -> dict[str, Any]:
    payloads = await _summaries(ys, "bist", codes, BIST_MODULES)
    rows = [c for c in (parse_consensus(p, "bist", code, today) for code, p in payloads.items()) if c is not None]
    return {"asked": min(len(codes), MAX_YAHOO), "consensus": await save_consensus(conn, rows, now)}


async def _with_closes(conn: Conn, ys: YahooSummary, raws: list[RawOpinion]) -> list[RawOpinion]:
    """The new rows get their day's close (Yahoo daily spark, only for the symbols that have one)."""
    known = await known_hashes(conn, [content_hash(r) for r in raws])
    new_codes = sorted({r.code for r in raws if content_hash(r) not in known})
    if not new_codes:
        return raws
    try:
        closes = await ys.daily_closes(new_codes)
    except ProviderError as exc:
        log.warning("yahoo daily closes: %s", _why(exc))
        return raws
    return [replace(r, price_on_date=close_on(closes.get(r.code, {}), r.opinion_date)) for r in raws]


async def run_yahoo_us(conn: Conn, ys: YahooSummary, now: datetime, today: date, codes: list[str]) -> dict[str, Any]:
    payloads = await _summaries(ys, "abd", codes, US_MODULES)
    consensus = [c for c in (parse_consensus(p, "abd", code, today) for code, p in payloads.items()) if c]
    raws = [r for code, p in payloads.items() for r in parse_history(p, code, today)]
    raws = await _with_closes(conn, ys, raws) if raws else raws
    out = await _store(conn, [normalise(r, today) for r in raws], now)
    return {**out, "asked": min(len(codes), MAX_YAHOO), "consensus": await save_consensus(conn, consensus, now)}


def us_codes(watched: Iterable[str]) -> list[str]:
    curated = [i.code for i in US_STOCKS if i.code not in NO_ANALYSTS]
    return list(dict.fromkeys([*curated, *(c for c in watched if US_CODE_RE.fullmatch(c))]))


async def _part(summary: dict[str, Any], name: str, body: Any) -> None:
    try:
        summary[name] = await body
    except ProviderError as exc:
        log.warning("opinions %s failed: %s", name, _why(exc))
        summary[name] = {"error": _why(exc)}


def _check(summary: dict[str, Any]) -> dict[str, Any]:
    if summary and all("error" in v for v in summary.values()):
        raise ProviderError("opinions: every source failed")
    return summary


async def run_bist(conn: Conn, f: Fetcher, ys: YahooSummary, now: datetime) -> dict[str, Any]:
    today = istanbul_date(now)
    summary: dict[str, Any] = {}
    mine = [c for c in await mine_bist(conn) if BIST_CODE_RE.fullmatch(c)]
    await _part(summary, "isyatirim", run_isyatirim(conn, f, now, today))
    await _part(summary, "hedeffiyat", run_hedeffiyat(conn, f, now, today, mine))
    wanted = list(dict.fromkeys([*mine, *await covered_bist(conn, now)]))
    await _part(summary, "yahoo", run_yahoo_bist(conn, ys, now, today, wanted))
    return _check(summary)


async def run_us(conn: Conn, ys: YahooSummary, now: datetime) -> dict[str, Any]:
    summary: dict[str, Any] = {}
    codes = us_codes(await watched_us(conn))
    await _part(summary, "yahoo", run_yahoo_us(conn, ys, now, istanbul_date(now), codes))
    return _check(summary)
