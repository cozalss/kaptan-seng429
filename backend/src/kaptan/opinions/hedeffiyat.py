"""hedeffiyat.com.tr: several houses' targets per BIST share (a third-party compilation; robots.txt `Allow: /`).

    https://www.hedeffiyat.com.tr/                       newest entries + a code → share-page directory
    https://www.hedeffiyat.com.tr/senet/<slug>-<id>      one share: every house's card (newest first) + the summary

A card (`<div id="Tahmin12260" data-href="/hedef-fiyat/…">`): the house (logo link title), the target
("585.00 ₺"), the label button ("Endeks Üstü Get.", its title says what changed) and the day
("Perşembe, 10 Aralık 2026"). The summary block: highest / lowest / average target, the number of houses and a count
per label. Kept: fields and the entry link. Not kept: the card titles' prose, report texts, re-hosted PDFs, and no
prices (the site removed them for BIST licensing). İş Yatırım's own cards are dropped: its own list is read directly.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Final

from kaptan.opinions.models import BIST_CODE_RE, ConsensusRow, RawOpinion, label, money
from kaptan.opinions.normalise import rating_of
from kaptan.text.turkish import join_key

PROVIDER: Final = "hedeffiyat"
BASE: Final = "https://www.hedeffiyat.com.tr"
HOME_URL: Final = f"{BASE}/"
SKIP_HOUSE: Final = "is yatirim"  # join_key("İş Yatırım (Menkul Değerler)"): read directly from its own list
MONTHS: Final = {
    "ocak": 1, "subat": 2, "mart": 3, "nisan": 4, "mayis": 5, "haziran": 6, "temmuz": 7, "agustos": 8,
    "eylul": 9, "ekim": 10, "kasim": 11, "aralik": 12,
}  # fmt: skip
CARD_START: Final = re.compile(r"<div[^>]*\bid=\"Tahmin(\d+)\"[^>]*>")
COMMENT: Final = re.compile(r"<!--.*?-->", re.S)
ATTR: Final = re.compile(r"([\w-]+)=\"([^\"]*)\"")
OPTION: Final = re.compile(r"<option[^>]*value=\"(/senet/[^\"]+)\"[^>]*>\s*([A-Z0-9]{3,6})\s+-")
SHARE_LINK: Final = re.compile(r"<a[^>]*href=\"(/senet/[^\"]+)\"[^>]*>\s*<strong>([A-Z0-9]{3,6})</strong>")
HOUSE_TAG: Final = re.compile(r"<a[^>]*class=\"kurumLogo\"[^>]*>")
TARGET: Final = re.compile(r"class=\"hedeffiyat badge[^\"]*\"[^>]*>\s*<span>([^<]*)</span>")
LABEL_TAG: Final = re.compile(r"(<a[^>]*class=\"btn btn-sm[^\"]*\"[^>]*>)([^<]*)</a>")
DAY: Final = re.compile(r"class=\"senettarih[^\"]*\"[^>]*>\s*([^<]*)")
LONG_DAY: Final = re.compile(r"(\d{1,2})\s+(\S+)\s+(\d{4})")
PRIOR_TARGET: Final = re.compile(r"([\d.,]+)\s*TL'den\s+([\d.,]+)\s*TL'ye")
PRIOR_LABEL: Final = re.compile(r"tavsiyesini\s+['\"]?([^'\"]+?)['\"]?'(?:dan|den|tan|ten)\s+['\"]?([^'\"]+?)['\"]?'")
SUMMARY_START: Final = "Kurum Sayısı"
SUMMARY_SPAN: Final = 4000
SUMMARY_FIGURE: Final = r"{name}\s*</div>\s*<div[^>]*>\s*([\d.,]+)"
HOUSES: Final = re.compile(r"Kurum Sayısı\s*<strong[^>]*>\s*(\d+)")
LABEL_COUNT: Final = re.compile(r"<label[^>]*>\s*([^<]+?)\s*</label>\s*<span[^>]*>\s*(\d+)\s*</span>")


@dataclass(frozen=True, slots=True)
class Card:
    entry_id: int
    code: str
    house: str
    label: str
    target: Decimal | None
    day: date
    url: str
    prior_label: str | None
    prior_target: Decimal | None


def attrs(tag: str) -> dict[str, str]:
    return {k: html.unescape(v) for k, v in ATTR.findall(tag)}


def long_day(text: str) -> date | None:
    """ "Perşembe, 10 Aralık 2026" → 2026-12-10; None when unreadable."""
    m = LONG_DAY.search(text)
    month = MONTHS.get(join_key(m.group(2))) if m else None
    if m is None or month is None:
        return None
    try:
        return date(int(m.group(3)), month, int(m.group(1)))
    except ValueError:
        return None


def directory(home: str) -> dict[str, str]:
    """Code → share-page path, from the home page's (commented-out) share list and its card links."""
    out = {code: path for path, code in OPTION.findall(home)}
    for path, code in SHARE_LINK.findall(home):
        out.setdefault(code, path)
    return out


def _chunks(page: str) -> Iterable[tuple[int, str]]:
    starts = list(CARD_START.finditer(page))
    for i, m in enumerate(starts):
        end = starts[i + 1].start() if i + 1 < len(starts) else m.end() + 6000
        yield int(m.group(1)), page[m.start() : end]


def _title_prior(title: str) -> tuple[str | None, Decimal | None]:
    """The previous label and target as the card's title states them ("… 450 TL'den 400 TL'ye düşürdü")."""
    target = PRIOR_TARGET.search(title)
    label_m = PRIOR_LABEL.search(title)
    return (label(label_m.group(1)) if label_m else None, money(target.group(1)) if target else None)


def _card(entry_id: int, chunk: str) -> Card | None:
    house_tag, label_tag = HOUSE_TAG.search(chunk), LABEL_TAG.search(chunk)
    code_m, day_m = SHARE_LINK.search(chunk), DAY.search(chunk)
    day = long_day(day_m.group(1)) if day_m else None
    if house_tag is None or label_tag is None or code_m is None or day is None:
        return None
    house = label(attrs(house_tag.group(0)).get("title"), 120)
    href = attrs(chunk[: chunk.find(">") + 1]).get("data-href", "")
    target_m = TARGET.search(chunk)
    prior_label, prior_target = _title_prior(attrs(label_tag.group(1)).get("title", ""))
    if not house or not href.startswith("/hedef-fiyat/"):
        return None
    return Card(
        entry_id=entry_id,
        code=code_m.group(2),
        house=house,
        label=label(html.unescape(label_tag.group(2))),
        target=money(target_m.group(1)) if target_m else None,
        day=day,
        url=f"{BASE}{href}",
        prior_label=prior_label,
        prior_target=prior_target,
    )


def cards(page: str) -> list[Card]:
    """Every readable card of a page (comments dropped first), in page order."""
    visible = COMMENT.sub("", page)
    return [c for c in (_card(i, chunk) for i, chunk in _chunks(visible)) if c is not None]


def recent_entries(home: str) -> dict[str, int]:
    """Code → the newest entry id shown on the home page."""
    out: dict[str, int] = {}
    for c in cards(home):
        out[c.code] = max(out.get(c.code, 0), c.entry_id)
    return out


def _with_history(found: list[Card]) -> list[Card]:
    """Each card's prior = the same house's next older card on the page, else what its title says."""
    ordered = sorted(found, key=lambda c: (c.day, c.entry_id), reverse=True)
    out: list[Card] = []
    for i, c in enumerate(ordered):
        older = next((o for o in ordered[i + 1 :] if o.house == c.house), None)
        if older is not None:
            c = Card(c.entry_id, c.code, c.house, c.label, c.target, c.day, c.url, older.label, older.target)
        out.append(c)
    return out


def parse_share(page: str, code: str) -> list[RawOpinion]:
    """A share page → its houses' opinions (other shares' cards and İş Yatırım's dropped). Pure."""
    mine = [c for c in cards(page) if c.code == code and not join_key(c.house).startswith(SKIP_HOUSE)]
    return [
        RawOpinion(
            segment="bist",
            code=code,
            source="hedeffiyat",
            institution=c.house,
            rating_raw=c.label,
            target=c.target,
            opinion_date=c.day,
            url=c.url,
            prior_rating_raw=c.prior_label,
            prior_target=c.prior_target,
        )
        for c in _with_history(mine)
        if BIST_CODE_RE.fullmatch(code)
    ]


def _figure(block: str, name: str) -> Decimal | None:
    m = re.search(SUMMARY_FIGURE.format(name=re.escape(name)), block)
    return money(m.group(1)) if m else None


def parse_consensus(page: str, code: str, url: str, today: date) -> ConsensusRow | None:
    """The share page's summary block (houses, label counts, lowest / average / highest target); None without one."""
    visible = COMMENT.sub("", page)
    start = visible.find(SUMMARY_START)
    houses = HOUSES.search(visible, max(start, 0)) if start >= 0 else None
    if houses is None:
        return None
    block = visible[max(start - SUMMARY_SPAN, 0) : start + SUMMARY_SPAN]
    counts = {"olumlu": 0, "notr": 0, "olumsuz": 0, "gorus_yok": 0}
    for name, n in LABEL_COUNT.findall(visible[start : start + SUMMARY_SPAN]):
        counts[rating_of(html.unescape(name)) or "gorus_yok"] += int(n)
    return ConsensusRow(
        segment="bist",
        code=code,
        source="hedeffiyat",
        as_of=today,
        n_opinions=int(houses.group(1)),
        positive=counts["olumlu"],
        neutral=counts["notr"],
        negative=counts["olumsuz"],
        target_low=_figure(block, "En Düşük Tahmin"),
        target_mean=_figure(block, "Ortalama Fiyat Tahmini"),
        target_median=None,
        target_high=_figure(block, "En Yüksek Tahmin"),
        url=url,
    )
