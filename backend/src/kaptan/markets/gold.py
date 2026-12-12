"""Gold: XAU spot from gold-api.com (keyless, real time) and gram altın in lira.

    gram altın = XAU/USD spot × USD/TRY ÷ 31.1034768   (one troy ounce in grams)

gold-api gives no day change, so the ounce's change is the day change of COMEX gold futures (Yahoo `GC=F`, same
direction, the futures premium cancels out in a percentage); the gram's change also carries the dollar's move
(Yahoo `TRY=X` previous close). The gram price is as old as the older of its two inputs.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Final

from kaptan.markets.models import Quote, dec

XAU_URL: Final = "https://api.gold-api.com/price/XAU"
TROY_OUNCE_G: Final = Decimal("31.1034768")
CENT: Final = Decimal("0.01")
FINE: Final = Decimal("0.0001")
HUNDRED: Final = Decimal(100)


def gram_gold(xau_usd: Decimal, usd_try: Decimal) -> Decimal:
    """Lira per gram, to the kuruş. Pure."""
    return (xau_usd * usd_try / TROY_OUNCE_G).quantize(CENT)


def _parse_time(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        out = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return out if out.tzinfo is not None else None


def parse_xau(payload: Any) -> Quote | None:
    """gold-api `/price/XAU` → the ounce in dollars; None when the answer has no positive price."""
    if not isinstance(payload, dict):
        return None
    price = dec(payload.get("price"))
    if price is None or price <= 0:
        return None
    return Quote("XAU", price, as_of=_parse_time(payload.get("updatedAt")), name="Ons altın", currency="USD")


def _older(a: datetime | None, b: datetime | None) -> datetime | None:
    if a is None or b is None:
        return a or b
    return min(a, b)


def _ounce(xau: Quote, futures: Quote | None) -> tuple[Quote, Decimal | None]:
    """The ounce with its day change, and the ounce's previous level (None when the change is unknown)."""
    assert xau.price is not None
    pct = None if futures is None else futures.change_pct
    if pct is None or pct <= -HUNDRED:
        return Quote("XAU", xau.price, as_of=xau.as_of, name="Ons altın", currency="USD"), None
    prev = xau.price / (1 + pct / HUNDRED)
    ounce = Quote(
        "XAU",
        xau.price,
        change=(xau.price - prev).quantize(FINE),
        change_pct=pct.quantize(FINE),
        prev_close=prev.quantize(FINE),
        as_of=xau.as_of,
        name="Ons altın",
        currency="USD",
    )
    return ounce, prev


def _gram(xau: Quote, prev_ounce: Decimal | None, usd: Quote) -> Quote:
    assert xau.price is not None and usd.price is not None
    price = gram_gold(xau.price, usd.price)
    as_of = _older(xau.as_of, usd.as_of)
    if prev_ounce is None or usd.prev_close is None:
        return Quote("ALTIN", price, as_of=as_of, name="Gram altın", currency="TRY")
    prev = prev_ounce * usd.prev_close / TROY_OUNCE_G
    return Quote(
        "ALTIN",
        price,
        change=(price - prev).quantize(CENT),
        change_pct=((price / prev - 1) * HUNDRED).quantize(FINE),
        prev_close=prev.quantize(CENT),
        as_of=as_of,
        name="Gram altın",
        currency="TRY",
    )


def gold_quotes(xau: Quote | None, usd_try: Quote | None, futures: Quote | None) -> dict[str, Quote]:
    """`ONS` (dollars per ounce) and `ALTIN` (lira per gram) from the spot, the dollar and the futures. Pure."""
    if xau is None or xau.price is None:
        return {}
    ounce, prev_ounce = _ounce(xau, futures)
    out = {"ONS": ounce}
    if usd_try is not None and usd_try.price is not None:
        out["ALTIN"] = _gram(xau, prev_ounce, usd_try)
    return out
