"""Label classes, the change against the previous opinion, data-quality flags and the fixed summary sentence."""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from decimal import Decimal

import pytest

from kaptan.opinions.models import RawOpinion
from kaptan.opinions.normalise import change_of, content_hash, normalise, rating_of, with_prior
from kaptan.opinions.summary import money_tr, summary_tr

TODAY = date(2026, 12, 12)
BASE = RawOpinion(
    segment="bist",
    code="KRGCL",
    source="isyatirim",
    institution="İş Yatırım",
    rating_raw="AL",
    target=Decimal("45.00"),
    opinion_date=date(2026, 12, 2),
    url="https://www.isyatirim.com.tr/x",
)


@pytest.mark.parametrize(
    ("raw", "cls"),
    [
        ("AL", "olumlu"), ("Endeks Üstü Get.", "olumlu"), ("Endeks Üstü Getiri", "olumlu"), ("Overweight", "olumlu"),
        ("TUT", "notr"), ("NÖTR", "notr"), ("End. Paralel Get.", "notr"),
        ("End. Altı Get.", "olumsuz"), ("Equal-Weight", "notr"), ("In-Line", "notr"),
        ("SAT", "olumsuz"), ("Underperform", "olumsuz"), ("Ö.Y.", "gorus_yok"), ("G.G.", "gorus_yok"),
        ("Tavsiye Yok", "gorus_yok"), ("Moonshot", None), ("", None),
    ],
)  # fmt: skip
def test_label_classes(raw: str, cls: str | None) -> None:
    assert rating_of(raw) == cls


def test_change_rules() -> None:
    d = Decimal
    assert change_of("olumlu", "notr", d(45), d(38)) == "up"
    assert change_of("notr", "olumlu", d(45), d(38)) == "down"
    assert change_of("olumlu", "olumlu", d(40), d(45)) == "down"
    assert change_of("olumlu", "olumlu", d(45), d(45)) == "same"
    assert change_of("olumlu", "gorus_yok", d(45), None) == "init"
    assert change_of("gorus_yok", "olumlu", None, d(45)) is None
    assert change_of("olumlu", None, d(45), None, "init") == "init"
    assert change_of("olumlu", None, d(45), None, "up") == "up"
    assert change_of("olumlu", None, d(45), None, "down") == "down"
    assert change_of("olumlu", None, d(45), None, "reit") == "same"
    assert change_of("olumlu", None, d(45), None) is None
    assert change_of("olumlu", None, d(45), d(45)) == "same"


def test_normalise_flags_instead_of_showing() -> None:
    ok = normalise(BASE, TODAY)
    assert (ok.rating, ok.change, ok.dq_flag) == ("olumlu", None, None)
    assert normalise(replace(BASE, rating_raw="Moonshot"), TODAY).dq_flag == "rating"
    assert normalise(replace(BASE, opinion_date=date(2026, 12, 13)), TODAY).dq_flag == "date"
    assert normalise(replace(BASE, target=Decimal(-1)), TODAY).dq_flag == "target"
    assert normalise(replace(BASE, ref_price=Decimal(5)), TODAY).dq_flag == "ratio"  # 45 / 5 = 9
    assert normalise(replace(BASE, ref_price=Decimal(300)), TODAY).dq_flag == "ratio"  # 0.15
    assert normalise(replace(BASE, ref_price=Decimal(300), price_on_date=Decimal(40)), TODAY).dq_flag is None
    no_view = normalise(replace(BASE, rating_raw="Ö.Y."), TODAY)
    assert no_view.rating == "gorus_yok" and no_view.raw.target is None and no_view.dq_flag is None


def test_hash_is_the_rows_identity() -> None:
    same = replace(BASE, prior_rating_raw="TUT", prior_target=Decimal(38), ref_price=Decimal(33))
    assert content_hash(same) == content_hash(BASE)
    assert content_hash(replace(BASE, target=Decimal("45"))) == content_hash(BASE)  # 45 == 45.00
    assert content_hash(replace(BASE, target=Decimal(46))) != content_hash(BASE)
    assert content_hash(replace(BASE, target=None)) != content_hash(BASE)
    assert len(content_hash(BASE)) == 64


def test_with_prior_fills_our_own_previous_opinion() -> None:
    row = with_prior(normalise(BASE, TODAY), "TUT", Decimal(38))
    assert (row.raw.prior_rating_raw, row.raw.prior_target, row.change) == ("TUT", Decimal(38), "up")
    same = with_prior(normalise(BASE, TODAY), "AL", Decimal(45))
    assert same.change == "same"


def _say(**kw: object) -> str:
    args: dict[str, object] = {
        "institution": "Toros Menkul", "rating": "olumlu", "rating_raw": "AL", "target": Decimal(48),
        "prior_rating_raw": None, "prior_target": None, "change": None, "currency": "TRY",
        "day": date(2026, 12, 7), "price_on_date": None,
    }  # fmt: skip
    args.update(kw)
    return summary_tr(**args)  # type: ignore[arg-type]


def test_summary_sentences() -> None:
    assert money_tr(Decimal("1234.5"), "USD") == "1.234,50 $"
    assert _say() == "Toros Menkul hedef fiyat olarak 48,00 ₺ verdi; görüşü “AL”. (7 Aralık 2026)"
    assert _say(prior_target=Decimal(44), change="up", price_on_date=Decimal("33.5")) == (
        "Toros Menkul hedef fiyatını yükseltti: 44,00 ₺ → 48,00 ₺. Görüşü “AL”. (7 Aralık 2026; o gün fiyat 33,50 ₺)"
    )
    assert _say(prior_target=Decimal(50), change="down").startswith("Toros Menkul hedef fiyatını düşürdü: 50,00 ₺")
    assert _say(prior_rating_raw="TUT", prior_target=Decimal(44), change="up") == (
        "Toros Menkul görüşünü yükseltti: “TUT” → “AL”; hedef fiyat 44,00 ₺ → 48,00 ₺. (7 Aralık 2026)"
    )
    assert _say(prior_rating_raw="SAT", change="up").startswith("Toros Menkul görüşünü yükseltti: “SAT” → “AL”; hedef")
    assert "görüşünü değiştirdi" in _say(prior_rating_raw="TUT", target=None, change=None)
    assert _say(prior_rating_raw="AL", prior_target=Decimal(48), change="same").startswith(
        "Toros Menkul hedef fiyatını 48,00 ₺ olarak korudu"
    )
    assert _say(change="init", currency="USD").startswith("Toros Menkul bu hisse için ilk görüşünü verdi: “AL”, hedef")
    assert _say(change="init", target=None).startswith("Toros Menkul bu hisse için ilk görüşünü verdi: “AL”.")
    assert _say(rating="gorus_yok", rating_raw="Ö.Y.", target=None).startswith(
        "Toros Menkul bu hisse için şu an görüş ve hedef fiyat vermiyor (“Ö.Y.”)."
    )
    assert _say(target=None) == "Toros Menkul görüşü: “AL”. (7 Aralık 2026)"
    for banned in ("analist", "portföy", "fırsat", "kaçırma", "hemen", "getiri potansiyeli"):
        assert banned not in _say(prior_target=Decimal(44), change="up").lower()
