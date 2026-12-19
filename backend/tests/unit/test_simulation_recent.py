"""kaptan.simulation.recent: only notices POST /simulation/run would take, the routes in turn, newest first."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from kaptan.simulation.recent import TEXT_MAX, RecentNotice, notice_of, pick

T0 = datetime(2026, 12, 18, 15, 0, tzinfo=UTC)
TEXT = (
    "Şirketimiz ile yurt dışında yerleşik bir müşteri arasında 12.500.000 ABD Doları tutarında tedarik sözleşmesi "
    "imzalanmıştır. Sözleşme kapsamındaki teslimatların 2027 yılı içinde tamamlanması planlanmaktadır."
)


def _row(**over: Any) -> dict[str, Any]:
    row = {
        "disclosure_index": 1713921,
        "ticker": "NETGL",
        "company_name": "Net Global A.Ş.",
        "subject": "Yeni İş İlişkisi",
        "summary": "Yeni İş İlişkisi",
        "published_at": T0,
        "body": TEXT,
        "in_universe": True,
        "watched": False,
        "restriction_kinds": [],
    }
    return {**row, **over}


def _notice(index: int, route: str, minutes: int) -> RecentNotice:
    return RecentNotice(
        index, "THYAO", "Türk Hava Yolları", "s", route, "başlık", TEXT, T0 - timedelta(minutes=minutes)
    )


def test_a_runnable_row_becomes_the_runs_own_shape() -> None:
    n = notice_of(_row())
    assert n is not None
    assert (n.ticker, n.subject, n.route, n.title) == ("NETGL", "Yeni İş İlişkisi", "E3", "Yeni İş İlişkisi")
    assert n.as_json()["published_at"] == "2026-12-18T15:00:00.000Z"


def test_rows_the_run_would_refuse_are_left_out() -> None:
    assert notice_of(_row(subject="Genel Kurul İşlemlerine İlişkin Bildirim")) is None  # not an agent subject
    assert notice_of(_row(body="Kısa metin, rakam yok ama yeterince uzun bir cümle")) is None  # not a notice
    assert len(TEXT * 60) > TEXT_MAX
    assert notice_of(_row(body=TEXT * 60)) is None  # over the run's text limit


def test_rows_the_pre_gate_would_veto_are_left_out() -> None:
    assert notice_of(_row(in_universe=False)) is None  # R03: an E3 outside the universe stops before any agent
    assert notice_of(_row(in_universe=False, watched=True)) is not None  # a watched company is read
    buyback = _row(subject="Payların Geri Alınmasına İlişkin Bildirim", summary="Pay geri alım işlemleri")
    assert notice_of({**buyback, "in_universe": False}) is None  # the list shows only followed companies, E1/E2 too
    assert notice_of({**buyback, "in_universe": False, "watched": True}) is not None
    assert notice_of(_row(restriction_kinds=["spk_tedbir"])) is None  # R04: a hard restriction
    assert notice_of(_row(restriction_kinds=["team_insider"])) is None  # R13: the person's insider list


def test_long_titles_are_clipped_to_the_runs_limit() -> None:
    n = notice_of(_row(summary="Ç" * 400))
    assert n is not None and len(n.title) == 200 and n.title.endswith("…")


def test_routes_take_turns_so_one_busy_route_cannot_fill_the_list() -> None:
    buybacks = [_notice(100 + i, "E1", i) for i in range(10)]
    rare = [_notice(1, "E3", 300), _notice(2, "E2", 200)]
    chosen = pick([*buybacks, *rare], 4)
    assert {n.route for n in chosen} == {"E1", "E2", "E3"}
    assert [n.published_at for n in chosen] == sorted((n.published_at for n in chosen), reverse=True)


def test_pick_never_returns_more_than_it_has() -> None:
    assert len(pick([_notice(1, "llm", 0)], 8)) == 1
    assert pick([], 8) == []
