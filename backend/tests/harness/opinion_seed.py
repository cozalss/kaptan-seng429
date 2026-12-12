"""Kurumlar ne diyor? rows of the fixture day (fictional houses and shares; seed.py loads them).

Written through the production store (kaptan.opinions.store), so the hashes and classes are the real ones.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final

from kaptan.opinions.models import ConsensusRow, RawOpinion
from kaptan.opinions.normalise import normalise
from kaptan.opinions.store import save_consensus, save_opinions
from tests.harness.clock import FIXTURE_DAY

ISY: Final = "https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/sirket-karti.aspx?hisse={code}"
HF: Final = "https://www.hedeffiyat.com.tr/hedef-fiyat/{code}-hedef-fiyat-{n}"
YAHOO: Final = "https://finance.yahoo.com/quote/{code}/analysis/"
HF_SHARE: Final = "https://www.hedeffiyat.com.tr/senet/"
D = Decimal


def _isy(code: str, rating: str, target: str | None, day: date, prior: str | None, prior_t: str | None) -> RawOpinion:
    return RawOpinion(
        "bist", code, "isyatirim", "İş Yatırım", rating, D(target) if target else None, day, ISY.format(code=code),
        prior, D(prior_t) if prior_t else None,
    )  # fmt: skip


def _hf(code: str, house: str, rating: str, target: str, day: date, n: int, prior: str, prior_t: str) -> RawOpinion:
    url = HF.format(code=code.lower(), n=n)
    return RawOpinion("bist", code, "hedeffiyat", house, rating, D(target), day, url, prior, D(prior_t))


def _us(code: str, house: str, rating: str, target: str, day: date, prior: str, prior_t: str, hint: str) -> RawOpinion:
    raw = RawOpinion("abd", code, "yahoo", house, rating, D(target), day, YAHOO.format(code=code), prior or None)
    return replace(raw, prior_target=D(prior_t) if prior_t else None, hint=hint, price_on_date=D("50.00"))


OPINIONS: Final = (
    _isy("KRGCL", "AL", "45.00", date(2026, 12, 2), "TUT", "38.00"),
    _isy("TMSLJ", "SAT", "8.00", date(2026, 11, 20), "TUT", "12.00"),
    _isy("ORNCM", "AL", "120.00", date(2025, 10, 1), None, None),
    _isy("DMOEN", "G.G.", None, date(2003, 12, 31), None, None),
    _hf("KRGCL", "Toros Menkul", "Al", "48.00", date(2026, 12, 7), 9002, "Tut", "44.00"),
    _hf("ORNEK", "Kuzey Menkul", "Nötr", "50.00", date(2026, 12, 15), 9010, "Nötr", "50.00"),
    _us("KRGUS", "Koru Capital", "Buy", "60.00", date(2026, 12, 10), "Hold", "50.00", "up"),
    _us("KRGUS", "Toros Securities", "Overweight", "55.00", date(2026, 12, 3), "Overweight", "58.00", "main"),
    _us("KRGUS", "Kuzey Partners", "Underperform", "40.00", date(2026, 11, 20), "", "", "init"),
)


def _consensus(segment: Any, code: str, source: Any, n: tuple[int, int, int], targets: tuple[str, ...]) -> Any:
    """One snapshot of 8 January; Yahoo gives a median, hedeffiyat an average."""
    low, mid, high = (D(t) for t in targets)
    yahoo = source == "yahoo"
    url = YAHOO.format(code=f"{code}.IS" if segment == "bist" else code) if yahoo else f"{HF_SHARE}{code.lower()}-77"
    price = D("33.48") if segment == "bist" else D("48.50")
    median, mean = (mid, None) if yahoo else (None, mid)
    return ConsensusRow(segment, code, source, date(2027, 1, 8), sum(n), *n, low, mean, median, high, url, price)


CONSENSUS: Final = (
    _consensus("bist", "KRGCL", "yahoo", (4, 1, 0), ("40.00", "45.00", "48.00")),
    _consensus("bist", "KRGCL", "hedeffiyat", (3, 1, 0), ("40.00", "45.13", "48.00")),
    _consensus("abd", "KRGUS", "yahoo", (7, 3, 1), ("40.00", "54.00", "60.00")),
)


async def load_opinions(conn: Any, at: datetime) -> dict[str, int]:
    rows = [normalise(r, FIXTURE_DAY) for r in OPINIONS]
    return {
        "core.analyst_opinion": await save_opinions(conn, rows, at),
        "core.analyst_consensus": await save_consensus(conn, CONSENSUS, at),
    }
