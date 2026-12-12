"""Labels into four plain classes, the change against the previous opinion, the content hash, data-quality checks.

Pure. The raw label is always kept; the class only sorts it ("Endeks Üstü Getiri", "Overweight" → olumlu).
A label this map does not know is flagged (stored, not shown) so a new wording never gets a wrong class.

Data quality (research §6.1): target > 0; date ≤ today; target ÷ price between 0.2 and 5 (else flagged, never shown);
a "no opinion" label (Ö.Y., G.G., Tavsiye Yok) shows no target.
"""

from __future__ import annotations

import hashlib
from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Final

from kaptan.opinions.models import Change, OpinionRow, Rating, RawOpinion
from kaptan.text.turkish import join_key

_CLASSES: Final[dict[Rating, tuple[str, ...]]] = {
    "olumlu": (
        "al", "guclu al", "endeks ustu getiri", "endeks ustu get", "endeks ustu", "ust getiri", "outperform",
        "overweight", "buy", "strong buy", "positive", "accumulate", "add", "market outperform", "sector outperform",
        "end ustu get", "end ustu getiri", "top pick", "conviction buy", "long term buy", "speculative buy",
        "moderate buy",
    ),
    "notr": (
        "tut", "notr", "endekse paralel getiri", "endekse paralel get", "endekse paralel", "endeks paralel getiri",
        "end paralel get", "end paralel getiri",
        "hold", "neutral", "equal weight", "market perform", "sector perform", "sector weight", "peer perform",
        "in line", "perform", "mixed", "market weight", "fair value",
    ),
    "olumsuz": (
        "sat", "endeks alti getiri", "endeks alti get", "endeks alti", "end alti get", "end alti getiri",
        "underperform", "underweight", "sell",
        "strong sell", "reduce", "negative", "market underperform", "sector underperform", "moderate sell",
    ),
    "gorus_yok": (
        "g g", "o y", "tavsiye yok", "oneri yok", "gozden geciriliyor", "not rated", "under review", "suspended",
        "kapsam disi",
    ),
}  # fmt: skip
RATING_OF: Final[dict[str, Rating]] = {key: cls for cls, keys in _CLASSES.items() for key in keys}
RANK: Final[dict[Rating, int]] = {"olumsuz": 0, "notr": 1, "olumlu": 2}
MIN_RATIO: Final = Decimal("0.2")
MAX_RATIO: Final = Decimal(5)


def rating_of(raw: str | None) -> Rating | None:
    """The class of a label; None for a label nobody listed."""
    return RATING_OF.get(join_key(raw or ""))


def _direction(new: Decimal | int, old: Decimal | int) -> Change:
    if new > old:
        return "up"
    return "down" if new < old else "same"


def change_of(
    rating: Rating,
    prior_rating: Rating | None,
    target: Decimal | None,
    prior_target: Decimal | None,
    hint: str | None = None,
) -> Change | None:
    """The change against the previous opinion: the class first, then the target, then the source's own word."""
    if hint == "init":
        return "init"
    if prior_rating is not None and prior_rating != rating:
        if prior_rating == "gorus_yok":
            return "init"  # a house that gave no opinion now gives one
        if rating == "gorus_yok":
            return None  # it stopped giving one: no direction
        return _direction(RANK[rating], RANK[prior_rating])
    if target is not None and prior_target is not None and target != prior_target:
        return _direction(target, prior_target)
    if hint in ("up", "down"):
        return "up" if hint == "up" else "down"
    if prior_rating is None and prior_target is None:
        return "same" if hint in ("main", "reit") else None
    return "same"


def content_hash(raw: RawOpinion) -> str:
    """The row's identity: who said what about which share on which day (prior fields left out)."""
    target = "" if raw.target is None else format(raw.target.normalize(), "f")
    parts = (raw.segment, raw.code, raw.source, raw.institution, raw.opinion_date.isoformat(), raw.rating_raw, target)
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()


def check(raw: RawOpinion, rating: Rating | None, today: date) -> str | None:
    """Why a row must not be shown (None = fine)."""
    if rating is None:
        return "rating"
    if raw.opinion_date > today:
        return "date"
    if raw.target is not None and raw.target <= 0:
        return "target"
    ref = raw.price_on_date or raw.ref_price
    if raw.target is not None and ref is not None and ref > 0 and not MIN_RATIO <= raw.target / ref <= MAX_RATIO:
        return "ratio"
    return None


def normalise(raw: RawOpinion, today: date) -> OpinionRow:
    """Class, change, data-quality flag and hash of one parsed opinion."""
    rating = rating_of(raw.rating_raw)
    if rating == "gorus_yok":
        raw = replace(raw, target=None)
    flag = check(raw, rating, today)
    prior = rating_of(raw.prior_rating_raw) if raw.prior_rating_raw else None
    cls: Rating = rating or "gorus_yok"
    change = change_of(cls, prior, raw.target, raw.prior_target, raw.hint)
    return OpinionRow(raw=raw, rating=cls, change=change, dq_flag=flag, content_hash=content_hash(raw))


def with_prior(row: OpinionRow, prior_rating_raw: str, prior_target: Decimal | None) -> OpinionRow:
    """`row` with the previous opinion we stored ourselves (when the source showed none)."""
    raw = replace(row.raw, prior_rating_raw=prior_rating_raw, prior_target=prior_target)
    prior = rating_of(prior_rating_raw)
    return replace(row, raw=raw, change=change_of(row.rating, prior, raw.target, prior_target, raw.hint))
