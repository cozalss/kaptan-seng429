"""The e2e harness's fresh day: what `reseed` leaves out, so the panel's suite meets the state its test double has.

`reseed` (tests/harness/seed.py) loads the recorded day for the integration tests. The panel's Playwright suite in
http mode (`npm run e2e:api`) starts every test from that day, the way the test double starts every test from an
empty localStorage. On top of the recorded rows this module:

- marks the recorded disclosures and issuers as KAP rows (`origin = 'kap'`): the live-only app reads nothing else,
  and the recorded day stands for a real KAP day;
- empties everything the person changes in the app (marks, alerts, notes, imports, the learning report, Telegram,
  the password) and puts the one-row tables back to their first state;
- applies the test's scenario (`Scenario`): a new install with no starting money, problems the workers report,
  disclosures that got no turn today, an alert channel set up.

Test databases only (the OWNER connection).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import cached_property
from typing import Any, Final

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb

from kaptan.audit.canonical import GENESIS_PREV_HASH, ChainFields, hash_of
from kaptan.brief.store import run_morning_brief
from kaptan.disclosures.counters import DEFERRED_REASON_TR
from kaptan.learn.rules_store import Change, record_change
from tests.harness.fixtures import DemoFixtures
from tests.harness.seed import empty_tables

#: Rows the person makes in the app; a fresh day has none of them.
PERSON_TABLES: Final = (
    "core.disclosure_read",
    "core.disclosure_saved",
    "core.disclosure_triage",
    "core.price_alerts",
    "core.signal_line",
    "learn.calibration",
    "learn.predictions",
    "learn.reports",
    "learn.rule_versions",
    "ops.agent_feed",
    "ops.alert_history",
    "ops.job_runs",
    "ops.morning_briefs",
    "ops.telegram_queue",
    "ops.telegram_sent",
    "trading.book_archive",
    "trading.broker_fee",
    "trading.closed_positions",
    "trading.corporate_book",
    "trading.corporate_notices",
    "trading.exit_signals",
    "trading.holding_notes",
    "trading.import_mappings",
    "trading.import_rows",
    "trading.insight_settings",
)
#: A new install has made no run before the starting money (kaptan.agents.feed defers every disclosure), so it has
#: no suggestion, order, position or money line yet.
NEW_INSTALL_EMPTY: Final = (
    "trading.book_ledger",
    "trading.fills",
    "trading.order_tickets",
    "trading.orders",
    "trading.positions",
    "trading.pnl_daily",
    "trading.approval_decisions",
    "trading.approvals",
    "trading.trade_proposals",
    "trading.agent_runs",
)
#: The recorded day still names the fictional MİSAL companies by their first name, ÖRNEK ("sample"), which the panel
#: renamed (kaptan-panel/src/mocks/issuers.ts) and its suite bans on screen. The harness shows the panel's names:
#: the rows are renamed after loading, and the audit chain is built from renamed records (`PanelFixtures`), so no
#: sealed record is ever changed after it was written.
OLD_NAMES: Final = (("ÖRNEK", "MİSAL"), ("Örnek", "Misal"))
RENAMED_TABLES: Final = (
    "core.issuers",
    "core.disclosures",
    "core.disclosure_texts",
    "trading.agent_runs",
    "trading.trade_proposals",
    "trading.approvals",
    "trading.orders",
    "trading.order_tickets",
    "trading.positions",
)
TEXT_COLUMNS_SQL: Final = """
SELECT table_schema || '.' || table_name AS t, column_name AS c, data_type AS ty
  FROM information_schema.columns
 WHERE table_schema || '.' || table_name = ANY(%s) AND data_type IN ('text', 'jsonb')
 ORDER BY 1, 2
"""
#: One-row tables, back to the row their migration wrote.
SINGLETONS: Final = ("auth.credentials", "ops.preferences", "ops.backup_request", "ops.telegram", "learn.settings")
#: Worker problems the harness can make (tests/harness/serve.py beats for the rest).
WORKER_PROBLEMS: Final = frozenset({"ingest_down", "ingest_stale", "agents_down", "scheduler_down"})
BACKUP_PROBLEMS: Final = frozenset({"backup_never", "backup_stale", "backup_failed"})
KNOWN_PROBLEMS: Final = WORKER_PROBLEMS | BACKUP_PROBLEMS | {"warming_up"}
#: The last nightly backup of a healthy install (the double's 9.5 h), and of a stale one (3 days).
BACKUP_AGE: Final = timedelta(hours=9.5)
STALE_BACKUP_AGE: Final = timedelta(hours=72)
#: The API's sentence for a deferral reason -> the reason code the feed writes.
REASON_OF_SENTENCE: Final = {text: code for code, text in DEFERRED_REASON_TR.items()}


#: Trading days of stored closes per share (the double's longest period, "all").
PRICE_DAYS: Final = 400
INDEX_TICKER: Final = "XU100"
INDEX_LAST: Final = 10_500.0
USD_TRY: Final = 34.2118
DAILY_VOLUME: Final = 1_250_000


#: The double's two KAP notices about KRGCL (kaptan-panel/src/lib/api/mock/corporate.ts): a dividend whose numbers
#: can be read, and a bonus issue whose numbers cannot. The recorded day already has KRGCL's dividend notice (no
#: text was recorded); its text is added, and the bonus issue is one more KAP row, published before it.
DIVIDEND_INDEX: Final = 1651224
DIVIDEND_TEXT: Final = (
    "Pay başına brüt kâr payı: 1,25 TL\nPay başına net kâr payı: 1,0625 TL\n"
    "Hak kullanım tarihi: 18.01.2027\nÖdeme tarihi: 20.01.2027"
)
BONUS_INDEX: Final = 9000002
BONUS_AT: Final = datetime(2027, 1, 11, 4, 30, tzinfo=UTC)
#: The double's two finished trades of the seeded book (kaptan-panel/src/lib/api/mock/insights.ts SEED_TRADES): bought
#: and sold through KAPtan's tickets before the day, one won and one lost. (ticker, qty, buy, bought, sell, sold)
#: The double's loser is DMOKM, which the recorded book still holds: a sale of it here would be priced at the
#: held lot's average, so the loser is DMOGD, a share the book does not hold.
SOLD_TRADES: Final = (
    ("TMSLJ", 800, 9.70, datetime(2027, 1, 1, 7, 30, tzinfo=UTC), 10.54, datetime(2027, 1, 7, 11, 20, tzinfo=UTC)),
    ("DMOGD", 200, 52.40, datetime(2026, 12, 27, 7, 30, tzinfo=UTC), 49.62, datetime(2027, 1, 5, 12, 5, tzinfo=UTC)),
)
#: The double's finished suggestions of the weeks before the day (kaptan-panel/src/lib/api/mock/reports.ts PAST):
#: the month before has results, so the Karne says how few they are and compares them. The recorded day has none
#: (its earlier cards are the book's history, run-hist-*, which no report counts). Two were let go; the two taken
#: are the sold trades, bought through their tickets. (n, ticker, suggested at, the card's status)
PAST_SUGGESTIONS: Final = (
    (1, "KRGTK", datetime(2026, 12, 8, 5, 20, tzinfo=UTC), "rejected"),
    (2, "MSLEL", datetime(2026, 12, 14, 5, 20, tzinfo=UTC), "expired"),
    (3, "DMOGD", datetime(2026, 12, 25, 5, 20, tzinfo=UTC), "approved"),
    (4, "TMSLJ", datetime(2026, 12, 31, 5, 20, tzinfo=UTC), "approved"),
)
#: A short planned period (sessions), so every one of them is over on the fixture day.
PAST_HOLDING: Final = (3, 5)
#: The recorded E1 card each past suggestion is copied from: its disclosure, run, proposal, approval and ticket.
PAST_SOURCE: Final = {
    "disclosure": 1640106, "run": "run-hist-106", "proposal": "prop-hist-106", "ticket": "T-2027-0111-028",
}  # fmt: skip
PAST_INDEX_BASE: Final = 9000100
#: The card's deadline and the ticket's validity: the next morning's 09:50 and 10:10 Istanbul.
PAST_DEADLINE: Final = timedelta(days=1, hours=1, minutes=30)
PAST_VALID: Final = timedelta(days=1, hours=1, minutes=50)
COLUMNS_SQL: Final = """
SELECT column_name AS c, data_type AS ty FROM information_schema.columns
 WHERE table_schema || '.' || table_name = %s AND is_generated = 'NEVER' ORDER BY ordinal_position
"""
#: When the scheduler builds the morning brief: 08:45 Istanbul.
BRIEF_AT: Final = timedelta(hours=5, minutes=45)
#: The double's weekly learning pass (kaptan-panel/src/lib/api/mock/learning.ts): one threshold stepped, three left.
LEARN_PASS_AT: Final = datetime(2026, 11, 27, 15, 45, tzinfo=UTC)
LEARN_CHANGE: Final = Change(
    rule="e1_capital_10d_min",
    from_value=0.0025,
    to_value=0.002,
    reason_tr="KAPtan geri alım eşiğini %0,25'ten %0,20'ye indirdi; geçmiş testte karar başına net getiri +0,4 puan "
    "arttı.",
    evidence={"gain_bps": 41, "ci_low_bps": 6, "ci_high_bps": 77, "n": 212},
)
LEARN_DOC: Final = {
    "kinds": [
        {"kind": "E1", "label_tr": "Geri alım", "n": 96, "hit_rate": 0.41, "mean_net": -0.0041, "median_net": -0.0083,
         "horizon_days": 20},
        {"kind": "E2", "label_tr": "Yönetici alımı", "n": 7, "hit_rate": 0.43, "mean_net": 0.0012,
         "median_net": -0.0021, "horizon_days": 20},
        {"kind": "E3", "label_tr": "Yeni iş", "n": 1209, "hit_rate": 0.38, "mean_net": -0.0128, "median_net": -0.0201,
         "horizon_days": 5},
        {"kind": "E4", "label_tr": "Finansal sonuç", "n": 5461, "hit_rate": 0.37, "mean_net": -0.0152,
         "median_net": -0.0219, "horizon_days": 5},
    ],
    "rejected": [
        {"rule": "e3_revenue_materiality_min", "label_tr": "Yeni iş büyüklük eşiği", "unit": "pct", "current": 0.1,
         "candidate": None, "reason_tr": "Geçmiş duyurularda bu kuralın ölçtüğü bilgi yok; denenemedi."},
        {"rule": "e2_min_value_try", "label_tr": "Yönetici alımı eşiği", "unit": "try", "current": 1_000_000,
         "candidate": 750_000,
         "reason_tr": "Yeterli olay yok: 750.000 TL ile geçmişte yalnızca 1 olay var; en az 50 gerekir."},
    ],
    "folds": [
        {"kind": "E3", "fold": "2022 → 2023", "n_train": 312, "n_val": 452, "error_ratio": 0.98},
        {"kind": "E4", "fold": "2022 → 2023", "n_train": 1705, "n_val": 1874, "error_ratio": 0.9997},
    ],
}  # fmt: skip


@dataclass(frozen=True, slots=True)
class Scenario:
    """The state a test starts in (the panel's `MockSeed`, e2e/helpers.ts)."""

    fresh: bool = False
    problems: tuple[str, ...] = ()
    deferred: int = 0
    deferred_reason: str | None = None
    ntfy: bool = False
    failing: bool = False

    def worker_down(self) -> frozenset[str]:
        return frozenset(self.problems) & WORKER_PROBLEMS


def renamed(text: str) -> str:
    for old, new in OLD_NAMES:
        text = text.replace(old, new)
    return text


def rechained(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The recorded audit records with the panel's names, hash-chained again from the genesis (kaptan.audit)."""
    out: list[dict[str, Any]] = []
    prev = GENESIS_PREV_HASH
    for e in entries:
        payload = json.loads(renamed(json.dumps(e["payload"], ensure_ascii=False)))
        fields = ChainFields(
            chain_pos=e["chain_pos"], occurred_at=e["occurred_at"], actor=e["actor"], action=e["action"],
            entity_type=e["entity_type"], entity_id=e["entity_id"], run_id=e["run_id"],
            strategy_version=e["strategy_version"], payload=payload,
        )  # fmt: skip
        digest = hash_of(prev, fields)
        out.append({**e, "payload": payload, "prev_hash": prev, "hash": digest})
        prev = digest
    return out


@dataclass(frozen=True)
class PanelFixtures(DemoFixtures):
    """The recorded day as the e2e harness seeds it: the audit records already carry the panel's names."""

    @cached_property
    def audit(self) -> list[dict[str, Any]]:
        return rechained(super().audit)


async def _clear_person_rows(conn: AsyncConnection[Any], started: datetime) -> None:
    await empty_tables(conn, PERSON_TABLES, how="delete")
    for table in SINGLETONS:
        await conn.execute(f"DELETE FROM {table}")  # noqa: S608 - fixed names
        await conn.execute(f"INSERT INTO {table} (id) VALUES (1)")  # noqa: S608
    await conn.execute("DELETE FROM core.reading_state")
    await conn.execute("INSERT INTO core.reading_state (id, read_through) VALUES (1, %s)", (started,))
    await conn.execute("DELETE FROM trading.book_epochs WHERE no > 1")  # the reseeded ledger is book 1
    await conn.execute(
        "UPDATE trading.book_epochs SET opened_at = '2020-01-01T00:00:00Z', closed_at = NULL, cash_at_close = NULL, "
        "equity_at_close = NULL, put_in_at_close = NULL WHERE no = 1"
    )


async def _job_rows(conn: AsyncConnection[Any], scenario: Scenario, fixture_now: datetime, real_now: datetime) -> None:
    """The warm-up has run; the nightly backup ran (unless a backup problem says otherwise)."""
    install = real_now - timedelta(days=30)
    rows: list[tuple[Any, ...]] = [("live_warmup", install, install + timedelta(minutes=20), True)]
    problems = set(scenario.problems)
    if "warming_up" in problems:
        rows.append(("live_warmup", real_now - timedelta(minutes=5), None, None))
    if "backup_stale" in problems:
        at = real_now - STALE_BACKUP_AGE
        rows.append(("backup", at - timedelta(minutes=2), at, True))
    elif "backup_failed" in problems:
        at = fixture_now - BACKUP_AGE
        rows.append(("backup", at - timedelta(minutes=2), at, False))
    elif "backup_never" not in problems:
        at = fixture_now - BACKUP_AGE
        rows.append(("backup", at - timedelta(minutes=2), at, True))
    async with conn.cursor() as cur:
        await cur.executemany(
            "INSERT INTO ops.job_runs (job, slot, trigger, started_at, finished_at, ok) "
            "VALUES (%s, 'e2e', 'schedule', %s, %s, %s)",
            rows,
        )


async def _deferred(conn: AsyncConnection[Any], scenario: Scenario, fixture_now: datetime) -> None:
    if scenario.deferred <= 0:
        return
    reason = REASON_OF_SENTENCE.get(scenario.deferred_reason or "", "daily_cap")
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT disclosure_index FROM core.disclosures WHERE NOT is_noise AND published_at <= %s "
            "ORDER BY published_at DESC LIMIT %s",
            (fixture_now, scenario.deferred),
        )
        indexes = [r["disclosure_index"] for r in await cur.fetchall()]
        seen = fixture_now - timedelta(minutes=10)
        await cur.executemany(
            "INSERT INTO ops.agent_feed (disclosure_index, status, reason, seen_at, updated_at) "
            "VALUES (%s, 'deferred', %s, %s, %s)",
            [(i, reason, seen, seen) for i in indexes],
        )


def price_walk(ticker: str, last: float, n: int, end: date) -> list[tuple[date, float]]:
    """The double's price walk (kaptan-panel/src/lib/api/mock/insight.ts `walk`): n weekdays ending at `end` on
    `last`, oldest first. Fiction, like the issuers; the same numbers in both modes."""
    seed = 7
    for ch in ticker:
        seed = (seed * 31 + ord(ch)) % 9973
    out: list[tuple[date, float]] = []
    price, day = last, end
    for _ in range(n):
        while day.weekday() >= 5:
            day -= timedelta(days=1)
        out.append((day, round(price, 2)))
        seed = (seed * 48271) % 2147483647
        price /= 1 + ((seed % 200) - 100) / 5000
        day -= timedelta(days=1)
    return out[::-1]


def _bars(ticker: str, last: float, end: date, source: str) -> list[tuple[Any, ...]]:
    walk = price_walk(ticker, last, PRICE_DAYS, end)
    rows: list[tuple[Any, ...]] = []
    for i, (d, close) in enumerate(walk):
        prev = walk[i - 1][1] if i else close
        rows.append((ticker, d, prev, close, max(prev, close), min(prev, close), DAILY_VOLUME, source))
    return rows


async def _prices(conn: AsyncConnection[Any], fixture_now: datetime) -> None:
    """Daily bars (open = the previous close) for every issuer and BIST 100, and the dollar (reference data:
    written once per database)."""
    async with conn.cursor() as cur:
        await cur.execute("SELECT EXISTS (SELECT 1 FROM core.prices_daily) AS has")
        row = await cur.fetchone()
        if row is not None and row["has"]:
            return
        end = fixture_now.date()
        await cur.execute("SELECT ticker, price FROM core.issuers ORDER BY ticker")
        rows = [bar for r in await cur.fetchall() for bar in _bars(r["ticker"], float(r["price"]), end, "isyatirim")]
        rows += _bars(INDEX_TICKER, INDEX_LAST, end, "yfinance")
        await cur.executemany(
            "INSERT INTO core.prices_daily (ticker, d, open, close, high, low, volume, price_basis, source) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, 'raw', %s)",
            rows,
        )
        friday = end - timedelta(days=3 if end.weekday() == 0 else 1)
        published = datetime.combine(friday, datetime.min.time(), UTC) + timedelta(hours=12, minutes=30)
        await cur.execute(
            "INSERT INTO core.fx_rates (d, currency, rate, available_at) VALUES (%s, 'USD', %s, %s) "
            "ON CONFLICT DO NOTHING",
            (friday, USD_TRY, published),
        )


async def _notices(conn: AsyncConnection[Any]) -> None:
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO core.disclosure_texts (disclosure_index, lang, body) VALUES (%s, 'tr', %s) "
            "ON CONFLICT (disclosure_index, lang) DO UPDATE SET body = EXCLUDED.body",
            (DIVIDEND_INDEX, DIVIDEND_TEXT),
        )
        await cur.execute(
            "INSERT INTO core.disclosures (disclosure_index, stock_codes, primary_ticker, company_name, "
            "disclosure_class, disclosure_type, subject, summary, reason, subject_route, subject_map_version, "
            "published_at, first_seen_at, available_at, ingest_source, origin) "
            "SELECT %s, stock_codes, primary_ticker, company_name, disclosure_class, disclosure_type, "
            "'Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim', 'Bedelsiz Sermaye Artırımı Tescili', 'NEW', "
            "subject_route, subject_map_version, %s, %s, %s, 'live', 'kap' "
            "FROM core.disclosures WHERE disclosure_index = %s",
            (BONUS_INDEX, BONUS_AT, BONUS_AT, BONUS_AT, DIVIDEND_INDEX),
        )


async def _drop_the_rest_of_the_day(conn: AsyncConnection[Any], fixture_now: datetime) -> None:
    """The recorded day goes on after 13:40 (hidden rows the old demo released one by one, and the demo scenarios'
    runs on them). A live install has nothing published after now, and the double shows the day up to 13:40 (its
    `visibleDisclosures`), so those rows and the runs on them are not part of the e2e day."""
    later = "SELECT disclosure_index FROM core.disclosures WHERE NOT visible AND published_at > %(now)s"
    runs = f"SELECT run_id FROM trading.agent_runs WHERE disclosure_index IN ({later})"  # noqa: S608
    proposals = f"SELECT proposal_id FROM trading.trade_proposals WHERE run_id IN ({runs})"  # noqa: S608
    params = {"now": fixture_now}
    await conn.execute("SET LOCAL session_replication_role = replica")
    await conn.execute(f"DELETE FROM trading.approval_decisions WHERE proposal_id IN ({proposals})", params)  # noqa: S608
    await conn.execute(f"DELETE FROM trading.approvals WHERE proposal_id IN ({proposals})", params)  # noqa: S608
    await conn.execute(f"DELETE FROM trading.trade_proposals WHERE run_id IN ({runs})", params)  # noqa: S608
    await conn.execute(f"DELETE FROM trading.agent_runs WHERE disclosure_index IN ({later})", params)  # noqa: S608
    await conn.execute(f"DELETE FROM core.disclosure_texts WHERE disclosure_index IN ({later})", params)  # noqa: S608
    await conn.execute("DELETE FROM core.disclosures WHERE NOT visible AND published_at > %(now)s", params)
    await conn.execute("SET LOCAL session_replication_role = origin")


async def _panel_names(conn: AsyncConnection[Any]) -> None:
    async with conn.cursor() as cur:
        await cur.execute(TEXT_COLUMNS_SQL, (list(RENAMED_TABLES),))
        columns = await cur.fetchall()
    for col in columns:
        table, name, kind = col["t"], col["c"], col["ty"]
        value = f"{name}::text" if kind == "jsonb" else name
        for old, new in OLD_NAMES:
            value = f"replace({value}, '{old}', '{new}')"
        cast = "::jsonb" if kind == "jsonb" else ""
        await conn.execute(
            f'UPDATE {table} SET "{name}" = {value}{cast} WHERE "{name}"::text LIKE %s OR "{name}"::text LIKE %s',  # noqa: S608
            ("%ÖRNEK%", "%Örnek%"),
        )


async def _sold_trades(conn: AsyncConnection[Any], tickets: dict[str, str]) -> None:
    """The finished trades; each buy is its suggestion's ticket (`tickets`: ticker -> ticket_no)."""
    rows: list[tuple[Any, ...]] = []
    for ticker, qty, buy, bought, sell, sold in SOLD_TRADES:
        cost, proceeds = round(qty * buy, 2), round(qty * sell, 2)
        rows.append(("buy", bought, cost, -cost, ticker, qty, buy, tickets.get(ticker)))
        rows.append(("sell", sold, proceeds, proceeds, ticker, -qty, sell, None))
    async with conn.cursor() as cur:
        await cur.executemany(
            "INSERT INTO trading.book_ledger (kind, occurred_at, recorded_at, amount_try, cash_delta, ticker, "
            "qty_delta, price, ticket_no) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
            [(k, at, at, amount, cash, t, q, price, no) for k, at, amount, cash, t, q, price, no in rows],
        )


async def _copy_row(conn: AsyncConnection[Any], table: str, key: str, value: Any, changes: dict[str, Any]) -> None:
    """One recorded row again under new values (`changes`); jsonb columns are merged into, not replaced."""
    async with conn.cursor() as cur:
        await cur.execute(COLUMNS_SQL, (table,))
        kinds = {r["c"]: r["ty"] for r in await cur.fetchall()}
        await cur.execute(f"SELECT * FROM {table} WHERE {key} = %s", (value,))  # noqa: S608 - fixed names
        source = await cur.fetchone()
    if source is None:
        raise RuntimeError(f"{table}: no recorded row {key} = {value!r} to copy")
    row: dict[str, Any] = {}
    for column, kind in kinds.items():
        new = changes.get(column, source[column])
        if kind == "jsonb" and isinstance(source[column], dict) and isinstance(new, dict):
            new = {**source[column], **new}
        row[column] = Jsonb(new) if kind == "jsonb" and new is not None else new
    names = ", ".join(f'"{c}"' for c in row)
    marks = ", ".join(["%s"] * len(row))
    await conn.execute(f"INSERT INTO {table} ({names}) VALUES ({marks})", list(row.values()))  # noqa: S608


def _iso(at: datetime) -> str:
    return at.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def _past_suggestions(conn: AsyncConnection[Any], fixture_now: datetime) -> dict[str, str]:
    """The finished suggestions of the weeks before the day; returns the taken ones' tickets (ticker -> ticket_no)."""
    async with conn.cursor() as cur:
        await cur.execute("SELECT ticker, name, price FROM core.issuers")
        issuers = {r["ticker"]: (r["name"], float(r["price"])) for r in await cur.fetchall()}
    bought = {ticker: (qty, buy, at) for ticker, qty, buy, at, _sell, _sold in SOLD_TRADES}
    tickets: dict[str, str] = {}
    for n, ticker, at, status in PAST_SUGGESTIONS:
        name, last = issuers[ticker]
        closes = dict(price_walk(ticker, last, PRICE_DAYS, fixture_now.date()))
        ref = closes[max(d for d in closes if d < at.date())]
        qty, limit, filled_at = bought.get(ticker, (round(50_000 / ref), round(ref * 1.02, 2), None))
        index, run, proposal = PAST_INDEX_BASE + n, f"run-past-{n}", f"prop-past-{n}"
        decided = at + timedelta(minutes=45)
        await _copy_row(conn, "core.disclosures", "disclosure_index", PAST_SOURCE["disclosure"], {
            "disclosure_index": index, "disclosure_oid": None, "stock_codes": [ticker], "primary_ticker": ticker,
            "company_name": name, "release_order": None,
            "published_at": at, "first_seen_at": at, "available_at": at, "created_at": at,
        })  # fmt: skip
        await _copy_row(conn, "trading.agent_runs", "run_id", PAST_SOURCE["run"], {
            "run_id": run, "disclosure_index": index, "ticker": ticker, "company_name": name, "run_set": "day",
            "started_at": at, "finished_at": at + timedelta(seconds=27), "created_at": at,
        })  # fmt: skip
        await _copy_row(conn, "trading.trade_proposals", "proposal_id", PAST_SOURCE["proposal"], {
            "proposal_id": proposal, "run_id": run, "ticker": ticker, "created_at": at,
            "doc": {"proposal_id": proposal, "run_id": run, "ticker": ticker, "disclosure_index": index,
                    "ref_price": ref, "limit_price": limit, "ref_price_at": _iso(at),
                    "holding_days_min": PAST_HOLDING[0], "holding_days_max": PAST_HOLDING[1]},
        })  # fmt: skip
        decision: dict[str, Any] = dict.fromkeys(("decided_by", "decided_role", "decided_at", "decision_comment"))
        if status != "expired":
            comment = "Onay." if status == "approved" else "Ana sayfadan geçildi."
            decision = {"decided_by": "sahip", "decided_role": "risk_officer", "decided_at": decided,
                        "decision_comment": comment}  # fmt: skip
        await _copy_row(conn, "trading.approvals", "proposal_id", PAST_SOURCE["proposal"], {
            **decision, "proposal_id": proposal, "run_id": run, "status": status, "created_at": at,
            "expires_at": at + PAST_DEADLINE, "approved_notional_try": None,
            "card": {"proposal_id": proposal, "run_id": run, "ticker": ticker, "company_name": name,
                     "status": status, "created_at": _iso(at), "expires_at": _iso(at + PAST_DEADLINE),
                     "decided_by": decision["decided_by"],
                     "decided_at": None if status == "expired" else _iso(decided),
                     "decision_comment": decision["decision_comment"], "disclosure_index": index,
                     "disclosure_url": f"https://www.kap.org.tr/tr/Bildirim/{index}", "qty": qty,
                     "limit_price": limit, "final_notional_try": round(qty * limit),
                     "requested_notional_try": round(qty * ref), "holding_days": list(PAST_HOLDING)},
        })  # fmt: skip
        if filled_at is None:
            continue
        no = f"T-{at:%Y-%m%d}-9{n:02d}"
        await _copy_row(conn, "trading.order_tickets", "ticket_no", PAST_SOURCE["ticket"], {
            "ticket_no": no, "order_id": f"ord-fis-past-{n}", "proposal_id": proposal, "run_id": run,
            "entry_status": "entered", "filled_qty": qty, "avg_price": limit, "filled_at": filled_at,
            "marked_at": filled_at, "note": None, "created_at": decided, "valid_until": at + PAST_VALID,
            "doc": {"ticket_no": no, "order_id": f"ord-fis-past-{n}", "proposal_id": proposal, "run_id": run,
                    "ticker": ticker, "company_name": name, "qty": qty, "ref_price": ref, "limit_price": limit,
                    "est_notional_try": round(qty * limit), "created_at": _iso(decided),
                    "approved_at": _iso(decided), "valid_until": _iso(at + PAST_VALID),
                    "approval_deadline": _iso(at + PAST_DEADLINE),
                    "kap_line_tr": f"idx {index} · Geri alım eşiği aşıldı",
                    "planned_exit_tr": f"{PAST_HOLDING[0]}. borsa günü kapanışı (en çok {PAST_HOLDING[1]} borsa günü)"},
        })  # fmt: skip
        tickets[ticker] = no
    return tickets


async def _learning(conn: AsyncConnection[Any]) -> None:
    """Last Friday's weekly pass: the change goes through the real store (a rules version and its audit record)."""
    await record_change(conn, LEARN_CHANGE, LEARN_PASS_AT, apply=True)
    await conn.execute(
        "INSERT INTO learn.reports (week, mode, created_at, takeaway_tr, doc) VALUES (%s, 'apply', %s, %s, %s)",
        (LEARN_PASS_AT.date(), LEARN_PASS_AT, LEARN_CHANGE.reason_tr, Jsonb(LEARN_DOC)),
    )


async def settle(
    conn: AsyncConnection[Any], scenario: Scenario, *, started: datetime, fixture_now: datetime, real_now: datetime
) -> None:
    """After `reseed`: the fresh day of the panel's suite, in the test's scenario. One transaction."""
    async with conn.transaction():
        await conn.execute("UPDATE core.disclosures SET origin = 'kap'")
        await conn.execute("UPDATE core.issuers SET origin = 'kap'")
        await _clear_person_rows(conn, started)
        await _drop_the_rest_of_the_day(conn, fixture_now)
        await _panel_names(conn)
        await _job_rows(conn, scenario, fixture_now, real_now)
        await _deferred(conn, scenario, fixture_now)
        await _prices(conn, fixture_now)
        await _notices(conn)
        await _learning(conn)
        if scenario.fresh:
            await empty_tables(conn, NEW_INSTALL_EMPTY, how="delete")
        else:  # a new install has no morning brief yet: it is built the first morning after the money
            await _sold_trades(conn, await _past_suggestions(conn, fixture_now))
            day = fixture_now.date()
            await run_morning_brief(conn, day, datetime.combine(day, datetime.min.time(), UTC) + BRIEF_AT)
