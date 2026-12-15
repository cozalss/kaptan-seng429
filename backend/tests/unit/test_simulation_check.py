"""The simulation's own front door: a typed-in notice is checked before a single model call is spent on it."""

from __future__ import annotations

import pytest

from kaptan.simulation.check import NOT_A_NOTICE, looks_like_a_notice, unknown_ticker_sentence


@pytest.mark.parametrize(
    "text",
    [
        "fenerbahçe şampiyon olucak mı bu arada sa",  # what a person typed to test it: no figure, a handful of words
        "asdasd asdasd asdasd asdasd asdasd asdasd asdasd asdasd asdasd asdasd asdasd asdasd 12",  # one word, repeated
        "Şirketimiz bugün çok önemli bir açıklama yapmıştır ve bu açıklama herkes için güzel olmuştur gerçekten.",
    ],
)
def test_text_that_is_not_a_notice_is_refused(text: str) -> None:
    assert looks_like_a_notice(text) is False


@pytest.mark.parametrize(
    "text",
    [
        "Şirketimiz yurt dışındaki bir müşterisinden 4.000.000 EUR tutarında sipariş almıştır. Teslimatın 2027 yılı "
        "içinde tamamlanması planlanmaktadır.",
        "Borsa İstanbul'da 1.250.000 TL nominal değerli pay, ortalama 298,40 TL fiyattan geri alınmıştır. Program "
        "kapsamında geri alınan payların sermayeye oranı %0,27'ye ulaşmıştır.",
    ],
)
def test_a_real_looking_notice_passes(text: str) -> None:
    assert looks_like_a_notice(text) is True


def test_the_sentences_say_what_to_do() -> None:
    assert unknown_ticker_sentence("TTG") == (
        "TTG diye bir BIST şirketi yok. Borsa İstanbul'da işlem gören bir hisse kodu yaz (THYAO, ASELS…)."
    )
    assert "tutar, tarih ya da oran" in NOT_A_NOTICE
