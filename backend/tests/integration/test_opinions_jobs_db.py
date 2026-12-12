"""The opinion jobs end to end on the seeded day with the harness's fake sources (tests/harness/outside.py,
synthetic pages): what is fetched, what is stored, what a second run adds. Nothing commits (`pg` rolls back)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

import httpx
import pytest

from kaptan.db import DictConn
from kaptan.markets import net as markets_net
from kaptan.markets.net import Net, ProviderError
from kaptan.opinions import runner
from kaptan.opinions.fetch import Fetcher
from kaptan.opinions.jobs import us_codes
from kaptan.settings import Settings
from kaptan.workers import scheduler as s
from tests.harness.clock import FIXTURE_ANCHOR
from tests.harness.outside import FakeOpinions, install_opinions

pytestmark = pytest.mark.integration

NOW = FIXTURE_ANCHOR


async def no_wait(_: float) -> None:
    return None


def quick(**kw: Any) -> Fetcher | None:
    """`open_fetcher` without the 2–3 s gaps (the fakes answer at once)."""
    client = markets_net.open_client(live=kw["live"])
    return None if client is None else Fetcher(Net(client, now=kw["now"]), sleep=no_wait)


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeOpinions:
    monkeypatch.setattr(markets_net, "fake_client", None)
    return install_opinions(lambda: NOW)


async def count(pg: DictConn, sql: str, *params: Any) -> int:
    cur = await pg.execute(sql, params)
    row = await cur.fetchone()
    assert row is not None
    return int(row["n"])


async def test_bist_run_reads_every_source_once(pg: DictConn, fake: FakeOpinions) -> None:
    await pg.execute("DELETE FROM core.analyst_consensus WHERE source = 'hedeffiyat'")  # never read before
    out = await runner.refresh(pg, live=True, now=NOW, markets=("bist",), fetcher=quick)
    bist = out["bist"]
    assert bist["isyatirim"] == {"rows": 6, "new": 3, "flagged": 1, "pages_failed": 0}  # 3 were seeded
    assert bist["hedeffiyat"]["pages"] == 2 and bist["hedeffiyat"]["unmapped"] >= 1  # KRGCL + ORNEK; ORNCM unknown
    assert bist["hedeffiyat"]["rows"] == 4 and bist["yahoo"]["consensus"] >= 3
    assert [c for c in fake.calls if c.startswith("isyatirim")] == [f"isyatirim:{x}" for x in runner_sectors()]
    assert "hedeffiyat:/senet/krgcl-koru-celik-a.s.-77" in fake.calls
    flagged = await count(pg, "SELECT count(*) AS n FROM core.analyst_opinion WHERE dq_flag = 'ratio'")
    assert flagged == 1  # ORNCM: a target eight times the price is kept, never shown
    toros = await count(
        pg,
        "SELECT count(*) AS n FROM core.analyst_opinion WHERE source = 'hedeffiyat' AND institution = %s "
        "AND change = 'up' AND prior_rating_raw = 'Tut'",
        "Toros Menkul",
    )
    assert toros >= 1
    assert await count(pg, "SELECT count(*) AS n FROM core.analyst_opinion WHERE institution = 'İş Yatırım' "
                           "AND source = 'hedeffiyat'") == 0  # fmt: skip
    again = await runner.refresh(pg, live=True, now=NOW, markets=("bist",), fetcher=quick)
    assert again["bist"]["isyatirim"]["new"] == 0
    assert again["bist"]["hedeffiyat"]["pages"] == 1  # KRGCL read today; ORNEK's page is still missing


def runner_sectors() -> tuple[str, ...]:
    from kaptan.opinions.isyatirim_takip import SECTORS

    return SECTORS


async def test_us_run_keeps_history_with_that_days_close(pg: DictConn, fake: FakeOpinions) -> None:
    await pg.execute("INSERT INTO core.market_watch (segment, code, added_at) VALUES ('abd', 'KRGUS', now())")
    out = await runner.refresh(pg, live=True, now=NOW, markets=("abd",), fetcher=quick)
    us = out["abd"]["yahoo"]
    assert us["asked"] == len(us_codes(["KRGUS"])) and us["consensus"] == us["asked"]
    assert us["flagged"] > 0  # "Moonshot" and a 900 $ target on every symbol
    cur = await pg.execute(
        "SELECT price_on_date, change FROM core.analyst_opinion WHERE code = 'KRGUS' AND institution = 'Doğu Research'"
    )
    row = await cur.fetchone()
    assert row is not None and float(row["price_on_date"]) == 45.0 and row["change"] == "same"
    assert "yahoo:spark-1d" in fake.calls


async def test_offline_and_failing_sources(pg: DictConn, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(markets_net, "fake_client", None)
    assert await runner.refresh(pg, live=False, now=NOW) == runner.OFFLINE

    def down(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    monkeypatch.setattr(markets_net, "fake_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(down)))
    with pytest.raises(ProviderError, match="every source failed"):
        await runner.refresh(pg, live=True, now=NOW, markets=("bist",), fetcher=quick)
    with pytest.raises(ProviderError):
        await runner.refresh(pg, live=True, now=NOW, markets=("abd",), fetcher=quick)


async def test_scheduler_slots_and_bodies(pg: DictConn, migrated: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    bist, us = s.BY_NAME["opinions_bist"], s.BY_NAME["opinions_us"]
    ctx = s.Ctx(settings=migrated.model_copy(update={"prices_live": False}), pool=None, redis=None, http=object)
    monkeypatch.setattr(markets_net, "fake_client", None)
    assert await bist.fn(pg, ctx, NOW.date(), NOW) == runner.OFFLINE
    assert await us.fn(pg, ctx, NOW.date(), NOW) == runner.OFFLINE
    ist = s.IST
    assert s.slot_of(bist, datetime(2027, 1, 11, 19, 30, tzinfo=ist)) == "2027-01-11"
    assert s.slot_of(bist, datetime(2027, 1, 11, 19, 29, tzinfo=ist)) is None
    assert s.slot_of(us, datetime(2027, 1, 12, 7, 30, tzinfo=ist)) == "2027-01-12"  # Tuesday
    assert s.slot_of(us, datetime(2027, 1, 11, 7, 30, tzinfo=ist)) is None  # Monday: New York was closed
    assert s.slot_of(us, datetime(2027, 1, 16, 7, 30, tzinfo=ist)) == "2027-01-16"  # Saturday


async def test_manual_refresh_command(migrated: Settings, monkeypatch: pytest.MonkeyPatch, capsys: Any) -> None:
    from kaptan.opinions import __main__ as cli

    monkeypatch.setattr(markets_net, "fake_client", None)
    args = cli.parse_args(["refresh", "--market", "abd", "--dry-run"])
    assert args.market == "abd" and args.dry_run
    offline = migrated.model_copy(update={"prices_live": False})
    assert await cli.main_async(offline, args) == runner.OFFLINE
    monkeypatch.setattr(cli, "get_settings", lambda: offline)
    monkeypatch.setattr(cli, "run", lambda coro: (coro.close(), runner.OFFLINE)[1])
    assert cli.main(["refresh"]) == 0
    assert "PRICES_LIVE=false" in capsys.readouterr().out
