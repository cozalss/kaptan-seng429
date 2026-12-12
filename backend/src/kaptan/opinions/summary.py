"""The one Turkish sentence under each opinion: a fixed template over the fields, never a report's words. Pure.

    "Toros Menkul hedef fiyatını düşürdü: 450,00 ₺ → 400,00 ₺. Görüşü “AL”. (6 Kasım 2026; o gün fiyat 300,00 ₺)"

Arrows instead of case endings on numbers ("450 TL'den"), so no suffix can come out wrong. No advice words, no
superlatives, no urgency: it repeats what the house said and when.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Final

from kaptan.approvals.fmt_tr import fmt_day_tr
from kaptan.opinions.models import Change, Currency, Rating
from kaptan.opinions.normalise import rating_of
from kaptan.rules.format import fmt_dec

SYMBOL: Final[dict[str, str]] = {"TRY": "₺", "USD": "$"}
VERB: Final[dict[str, str]] = {"up": "yükseltti", "down": "düşürdü"}


def money_tr(value: Decimal | float, currency: Currency) -> str:
    """490 → "490,00 ₺"; 1234.5 USD → "1.234,50 $"."""
    return f"{fmt_dec(float(value), 2)} {SYMBOL[currency]}"


def _rating_changed(rating: Rating, prior_raw: str | None) -> bool:
    if not prior_raw:
        return False
    prior = rating_of(prior_raw)
    return prior is not None and prior != rating


def _head(
    institution: str,
    rating: Rating,
    rating_raw: str,
    target: Decimal | None,
    prior_raw: str | None,
    prior_target: Decimal | None,
    change: Change | None,
    currency: Currency,
) -> str:
    def m(x: Decimal) -> str:
        return money_tr(x, currency)

    if rating == "gorus_yok":
        return f"{institution} bu hisse için şu an görüş ve hedef fiyat vermiyor (“{rating_raw}”)."
    if change == "init":
        return f"{institution} bu hisse için ilk görüşünü verdi: “{rating_raw}”" + (
            f", hedef fiyat {m(target)}." if target is not None else "."
        )
    moved = target is not None and prior_target is not None and target != prior_target
    if _rating_changed(rating, prior_raw):
        verb = VERB.get(change or "", "değiştirdi")
        tail = ""
        if moved and target is not None and prior_target is not None:
            tail = f"; hedef fiyat {m(prior_target)} → {m(target)}"
        elif target is not None:
            tail = f"; hedef fiyat {m(target)}"
        return f"{institution} görüşünü {verb}: “{prior_raw}” → “{rating_raw}”{tail}."
    if moved and target is not None and prior_target is not None:
        verb = "yükseltti" if target > prior_target else "düşürdü"
        return f"{institution} hedef fiyatını {verb}: {m(prior_target)} → {m(target)}. Görüşü “{rating_raw}”."
    if target is not None and change == "same":
        return f"{institution} hedef fiyatını {m(target)} olarak korudu; görüşü “{rating_raw}”."
    if target is not None:
        return f"{institution} hedef fiyat olarak {m(target)} verdi; görüşü “{rating_raw}”."
    return f"{institution} görüşü: “{rating_raw}”."


def summary_tr(
    *,
    institution: str,
    rating: Rating,
    rating_raw: str,
    target: Decimal | None,
    prior_rating_raw: str | None,
    prior_target: Decimal | None,
    change: Change | None,
    currency: Currency,
    day: date,
    price_on_date: Decimal | None,
) -> str:
    head = _head(institution, rating, rating_raw, target, prior_rating_raw, prior_target, change, currency)
    when = fmt_day_tr(day)
    if price_on_date is not None:
        return f"{head} ({when}; o gün fiyat {money_tr(price_on_date, currency)})"
    return f"{head} ({when})"
