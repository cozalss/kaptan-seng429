"""The opinions' value types: what a parser reads, what is stored, a consensus snapshot. Decimal inside."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any, Final, Literal

from kaptan.text.turkish import clean_text, parse_tr_decimal

Segment = Literal["bist", "abd"]
Source = Literal["isyatirim", "hedeffiyat", "yahoo"]
ConsensusSource = Literal["yahoo", "hedeffiyat"]
Rating = Literal["olumlu", "notr", "olumsuz", "gorus_yok"]
Change = Literal["up", "down", "init", "same"]
Currency = Literal["TRY", "USD"]

CURRENCY: Final[dict[str, Currency]] = {"bist": "TRY", "abd": "USD"}
BIST_CODE_RE: Final = re.compile(r"^[A-Z0-9]{3,6}$")
US_CODE_RE: Final = re.compile(r"^[A-Z0-9-]{1,10}$")
MAX_INSTITUTION: Final = 120
MAX_LABEL: Final = 60


@dataclass(frozen=True, slots=True)
class RawOpinion:
    """One opinion as a source shows it. `hint`: the source's own word for the change (Yahoo `action`).
    `ref_price`: a price to sanity-check the target against (the close on the page, Yahoo's current price)."""

    segment: Segment
    code: str
    source: Source
    institution: str
    rating_raw: str
    target: Decimal | None
    opinion_date: date
    url: str
    prior_rating_raw: str | None = None
    prior_target: Decimal | None = None
    hint: str | None = None
    ref_price: Decimal | None = None
    price_on_date: Decimal | None = None

    @property
    def currency(self) -> Currency:
        return CURRENCY[self.segment]


@dataclass(frozen=True, slots=True)
class OpinionRow:
    """A normalised opinion, ready to store. `dq_flag` set = stored but never shown (normalise.check)."""

    raw: RawOpinion
    rating: Rating
    change: Change | None
    dq_flag: str | None
    content_hash: str


@dataclass(frozen=True, slots=True)
class ConsensusRow:
    segment: Segment
    code: str
    source: ConsensusSource
    as_of: date
    n_opinions: int
    positive: int
    neutral: int
    negative: int
    target_low: Decimal | None
    target_mean: Decimal | None
    target_median: Decimal | None
    target_high: Decimal | None
    url: str
    price_at_fetch: Decimal | None = None

    @property
    def currency(self) -> Currency:
        return CURRENCY[self.segment]


def money(value: Any) -> Decimal | None:
    """A positive finite amount from a JSON number or a page's text ("585,00 ₺", "31,26", "585.00"); else None."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float | Decimal):
        try:
            out: Decimal | None = Decimal(str(value))
        except InvalidOperation:
            return None
    else:
        out = parse_tr_decimal(str(value).replace("₺", "").replace("$", ""))
    if out is None or not out.is_finite() or out <= 0:
        return None
    return out


def label(value: Any, limit: int = MAX_LABEL) -> str:
    """A page's label as shown, cleaned and capped (never empty: "" stays "")."""
    return clean_text(str(value or ""))[:limit]
