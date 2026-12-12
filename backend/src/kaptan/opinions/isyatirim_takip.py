"""İş Yatırım "Hisse Senedi Takip ve Öneri Listesi": rating, target and date per covered share, plus what the rating
and target were one week, one month and three months ago (so a raise or a cut is visible from the first fetch).

    https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/takip-listesi.aspx?sektor=0001   (six sector pages)

Server-rendered tables (checked 2026-12-12): `takiphedeffiyat` =
`Kod | Öneri | Hedef Fiyat | Getiri Potansiyeli | Öneri Tarihi | (Öneri | Hedef | Değ.) × 1 hafta, 1 ay, 3 ay önce`
and `takipozet` (… | Kapanış | Piyasa Değeri): the close is only used to sanity-check the target. The path is allowed
by isyatirim.com.tr/robots.txt. İş Yatırım does not rate its parent (İş Bankası: "Ö.Y."). Only fields are kept; the
company card is the link.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from html.parser import HTMLParser
from typing import Final

from kaptan.opinions.models import BIST_CODE_RE, RawOpinion, label, money

INSTITUTION: Final = "İş Yatırım"
PROVIDER: Final = "isyatirim"
LIST_URL: Final = "https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/takip-listesi.aspx"
CARD_URL: Final = "https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/sirket-karti.aspx?hisse={code}"
#: Sanayi (the default page), Banka, Sigorta, GYO, Holding, Finansal Kiralama.
SECTORS: Final = ("00", "0001", "0040", "0015", "0019", "0014")
DATE_FMT: Final = "%d.%m.%Y"
#: The (rating, target) columns of one week, one month and three months ago, nearest first.
PRIOR_COLUMNS: Final = ((5, 6), (8, 9), (11, 12))
MIN_CELLS: Final = 14


class _Tables(HTMLParser):
    """Collects the cell texts of every `<table data-csvname=…>` (no nested tables on these pages)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: dict[str, list[list[str]]] = {}
        self._name: str | None = None
        self._row: list[str] | None = None
        self._cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "table":
            name = dict(attrs).get("data-csvname")
            self._name = name
            if name:
                self.tables.setdefault(name, [])
        elif self._name and tag == "tr":
            self._row = []
        elif self._row is not None and tag in ("td", "th"):
            self._cell = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "table":
            self._name = None
        elif tag in ("td", "th") and self._row is not None and self._cell is not None:
            self._row.append(label("".join(self._cell), 200))
            self._cell = None
        elif tag == "tr" and self._name and self._row is not None:
            if self._row:
                self.tables[self._name].append(self._row)
            self._row = None

    def handle_data(self, data: str) -> None:
        if self._cell is not None:
            self._cell.append(data)


def tables_of(page: str) -> dict[str, list[list[str]]]:
    reader = _Tables()
    reader.feed(page)
    reader.close()
    return reader.tables


def _day(text: str) -> date | None:
    try:
        return datetime.strptime(text.strip(), DATE_FMT).date()
    except ValueError:
        return None


def prior_of(cells: list[str], rating: str, target: Decimal | None) -> tuple[str | None, Decimal | None]:
    """The nearest earlier (rating, target) that differs from today's; (None, None) when all are the same.

    A blank earlier target is unknown (the one-week column is often blank), so only its rating counts."""
    for r_col, t_col in PRIOR_COLUMNS:
        before, before_target = cells[r_col], money(cells[t_col])
        if not before:
            continue
        if before != rating or (before_target is not None and target is not None and before_target != target):
            return before, before_target
    return None, None


def closes_of(tables: dict[str, list[list[str]]]) -> dict[str, Decimal]:
    """Code → today's close from `takipozet` (column 5)."""
    out: dict[str, Decimal] = {}
    for cells in tables.get("takipozet", []):
        price = money(cells[5]) if len(cells) > 5 else None
        if price is not None and BIST_CODE_RE.fullmatch(cells[0]):
            out[cells[0]] = price
    return out


def parse_takip(page: str) -> list[RawOpinion]:
    """One sector page → one opinion per covered share (rows without a code or a date are skipped). Pure."""
    tables = tables_of(page)
    closes = closes_of(tables)
    out: list[RawOpinion] = []
    for cells in tables.get("takiphedeffiyat", []):
        if len(cells) < MIN_CELLS or not BIST_CODE_RE.fullmatch(cells[0]):
            continue  # the header rows
        code, rating = cells[0], cells[1]
        day = _day(cells[4])
        if not rating or day is None:
            continue
        target = money(cells[2])
        prior_rating, prior_target = prior_of(cells, rating, target)
        out.append(
            RawOpinion(
                segment="bist",
                code=code,
                source="isyatirim",
                institution=INSTITUTION,
                rating_raw=rating,
                target=target,
                opinion_date=day,
                url=CARD_URL.format(code=code),
                prior_rating_raw=prior_rating,
                prior_target=prior_target,
                ref_price=closes.get(code),
            )
        )
    return out


def sector_params(sector: str) -> dict[str, str] | None:
    """The query of one sector page (the default page needs none)."""
    return None if sector == SECTORS[0] else {"sektor": sector}
