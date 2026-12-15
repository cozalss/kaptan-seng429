"""A typed-in notice is checked before a single model call is spent on it (POST /simulation/run answers 422).

The real system never needs this: KAP only sends notices of listed companies, written as notices. A person typing into
/simulation can send anything, so two things are checked here, in code, in microseconds:

- the ticker is a company KAPtan knows (core.issuers); its real name replaces whatever was typed;
- the text reads like a notice: enough different words and at least one figure (an amount, a date, a ratio: every notice
  that goes to the analysts carries one).

What passes here can still be nonsense with numbers in it; the Reader then says so (it abstains), and the result says
the text was not understood instead of "Beklemede".
"""

from __future__ import annotations

import re
from typing import Any, Final

MIN_WORDS: Final = 12
MIN_DISTINCT_WORDS: Final = 8
_WORD = re.compile(r"[^\W\d_]{2,}", re.UNICODE)
_DIGIT = re.compile(r"\d")

NOT_A_NOTICE: Final = (
    "Bu metin bir KAP bildirimine benzemiyor. Bildirimler en az birkaç cümledir ve bir tutar, tarih ya da oran içerir; "
    "örneklerden birini seçip üzerinde değişiklik yapabilirsin. Model çağrısı yapılmadı."
)
ISSUER_SQL: Final = "SELECT name FROM core.issuers WHERE ticker = %s"


def unknown_ticker_sentence(ticker: str) -> str:
    return f"{ticker} diye bir BIST şirketi yok. Borsa İstanbul'da işlem gören bir hisse kodu yaz (THYAO, ASELS…)."


def looks_like_a_notice(text: str) -> bool:
    """Enough different words to be sentences, and a figure somewhere."""
    words = [w.casefold() for w in _WORD.findall(text)]
    return len(words) >= MIN_WORDS and len(set(words)) >= MIN_DISTINCT_WORDS and bool(_DIGIT.search(text))


async def issuer_name(conn: Any, ticker: str) -> str | None:
    """The company's name as KAPtan stores it; None when no such ticker is known."""
    async with conn.cursor() as cur:
        await cur.execute(ISSUER_SQL, (ticker,))
        row = await cur.fetchone()
    return None if row is None else str(row["name"] or ticker)
