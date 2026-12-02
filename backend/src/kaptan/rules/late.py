"""LATE.price_ran (06 §8.3, 2026-12-02, kullanıcı kararı, test edilmedi): a late-caught notice is skipped when the
price already ran away from the last close before the notice.

    move  = late entry price / last close before publication − 1
    skip  ⇔ move ≥ LATE_MAX_EDGE_SHARE × expected edge

Why one half: the expected edge is the median abnormal return measured from an on-time entry. A late buyer gets
roughly edge − move. With the cut at half, what is left is at least half the edge, and since R06 already asks
edge ≥ 2 × cost, the half left still covers the round-trip cost. A fall (negative move) never blocks.
Only runs in late mode reach this check (the on-time path has no `late_move`).
"""

from __future__ import annotations

from decimal import Decimal
from typing import Final

from kaptan.rules.events import Check
from kaptan.rules.format import fmt_signed_pct

LATE_MAX_EDGE_SHARE: Final = Decimal("0.5")
RULE: Final = "LATE.price_ran"
CODE: Final = "LATE_PRICE_RAN"


def late_check(move: float, expected_edge_bps: float) -> Check:
    """The trace row; `passed` False = NO_TRADE "fiyat çoktan kaçtı"."""
    limit = float(LATE_MAX_EDGE_SHARE) * expected_edge_bps / 10_000
    ok = move < limit
    observed, threshold = fmt_signed_pct(move, 1), f"< {fmt_signed_pct(limit, 1)}"
    detail = (
        f"Geç yakalandı; fiyat bildirimden bu yana {observed} oynadı, beklenen kazancın yarısının altında."
        if ok
        else f"Fiyat çoktan kaçtı: {observed} (beklenen kazancın yarısı {fmt_signed_pct(limit, 1)})."
    )
    return Check(RULE, ok, observed, threshold, detail)
