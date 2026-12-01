"""Events R03 (the 75-stock universe) does not veto: E1 buyback and E2 insider open-market buy (06 R03, 2026-12-01).

Why: the sealed 2025–26 holdout measured both on all stocks, not only the universe (E2 H20 n=205, +2,49 % net;
E1 H20 n=960, +0,20 % net; neither significant). The person accepted that risk on 2026-12-01. Only R03 steps
aside: restrictions (R04), the blocklist (R13), edge ≥ 2 × cost (R06), the ADV and position caps (R07) and the
event's own rules (E1.capital_10d, E2.open_market, …) still apply. E3/E4 outside the universe stay vetoed.
"""

from __future__ import annotations

from typing import Final

UNIVERSE_EXEMPT_EVENTS: Final = frozenset({"E1", "E2"})

#: Said on the pre-gate line and the R03 check (audit / explain).
EXEMPT_NOTE: Final = "geri alım / içeriden alım bildirimi: evren kuralı uygulanmaz"

#: Said on a suggestion card for an exempt stock outside the universe (plain words; the size really is ADV-capped).
EXEMPT_OUTSIDE_NOTE: Final = (
    "Bu hisse KAPtan'ın baktığı hisse listesinin dışında; geri alım ya da içeriden alım bildirimi olduğu için "
    "inceledim. İşlem hacmi düşük olabilir: gösterilen fiyattan almak ya da sonra satmak zor olabilir. "
    "Tutarı günlük hacme göre sınırladım."
)


def universe_exempt(event_or_route: str | None) -> bool:
    """True for an event type (or subject route) R03 lets through outside the universe."""
    return event_or_route in UNIVERSE_EXEMPT_EVENTS
