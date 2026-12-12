# KAPtan backend: how the parts fit

This file was the work plan of the first build (four roles, a demo day, SimBIST). That model is gone: KAPtan is for
one person, runs on real data only, and keeps one book, the person's own. [README.md](README.md) has the run
instructions and decisions; the API contract is [`../kaptan-panel/API.md`](../kaptan-panel/API.md) and the zod schemas
in `../kaptan-panel/src/lib/` decide every response shape. The old plan is in git history (commit be4a4de and before).

## The flow

1. **Read.** `workers/ingest_worker` polls KAP and stores disclosures (`ingest/`); `prices/` stores raw daily bars.
2. **Think.** `workers/agent_worker` consumes the feed (`agents/feed.py`): caps, quota and the starting-money check
   decide whether a disclosure gets a run; the LangGraph pipeline (`agents/`, `rules/`, `llm/`) ends in a proposal.
3. **Gate.** `risk/gate.py` (R03–R16; R01 and R02, the old stop rules, are retired) judges the proposal against the person's real book (`risk/book.py`, `risk/desk.py`).
   A card appears in `/approvals`.
4. **Decide.** The person approves (`approvals/service.py`). That writes a ticket only (`brokers/ticket.py`,
   `GuardedBroker`: cooldown and hard cap, checked again at send; a refusal is a 409 and the
   approval is rolled back).
5. **Record.** The person enters the order at their own bank and marks the ticket entered with the real fill
   (`approvals/service.mark_ticket`): `portfolio/` opens or closes the position and `portfolio/ledger.py` moves cash.
6. **Watch.** There is no stop and no automatic brake: a loss never halts anything, the person decides.
   `portfolio/exits.py` (after the 18:30 prices) raises X1–X6 exit suggestions for positions a ticket opened;
   `risk/pnl_eod.py` closes the day. `alerts/` tells the person (no ticker, no amount) and `ops/system_status.py`
   says whether KAPtan is really working.

## The one book (`trading.book_ledger`, migration 0026)

Every movement of the person's money and shares is a ledger row: `start`, `deposit`, `withdrawal`, `holding` (a
share owned before KAPtan), `buy`, `sell`. Cash, shares and the money put in are sums over it
(`risk/book.py` `own_book`). A deposit or withdrawal is an outside flow: the day-start level and the peak are
shifted by it, so it is neither a gain nor a loss. Before the `start` row exists the book is empty, every number is
0, `needs_setup` is true, and no run reaches an LLM (`waiting_for_money`).

| Endpoint | What |
|---|---|
| `GET /me/overview`, `GET/POST /me/money` | the home screen figures; start, deposit, withdrawal |
| `POST /me/holdings`, `POST /me/holdings/{id}/sell` | a share owned before KAPtan; selling it |
| `GET /approvals`, `POST /approvals/{id}/decision` | suggestions; approve = ticket |
| `GET /tickets`, `POST /tickets/{no}/mark` | the ticket; the real fill with its commission (late fills kept, flagged) |
| `GET /portfolio/positions`, `/portfolio/pnl`, `GET /risk/status` | the same book, marked to the last stored price |
| `GET /system/status`, `GET /me/alerts`, `POST /me/alerts/test` | is it working; phone / e-mail alerts |

## Rules for changes

- The zod schema decides a response; the pydantic mirror (`domain/schemas/`) follows it. After a panel schema change:
  `node tests/contract/export_schemas.mjs`.
- A write is `async with conn.transaction():` around the state change and its audit record
  (`audit/writer.append`); publish SSE after the commit. Book writes take `ledger.lock()` first.
- Time comes from `app.state.clock.now()`, never `datetime.now()`, for domain time.
- Money is Decimal inside (`cents()`), JSON numbers outside.
- New SQL is one migration (`migrations/versions/00NN_*.py`); never edit an earlier one.
- Tests: `tests/harness/` holds the recorded fixture day, the replay LLM and the fixed clock, test doubles only.
  Tests on the own book start from `empty_book` and `start_money` (`tests/integration/order_support.py`).
  Each parallel worker uses its own test database and Redis DB through `TEST_DATABASE_URL`,
  `TEST_DATABASE_OWNER_URL` and `REDIS_URL`.
- Done = `uv run pytest` (coverage at least 90 %), `ruff check`, `ruff format --check`, `mypy` clean.

## Piyasalar (`kaptan.markets`, `/api/v1/markets/*`, migration 0043)

Prices of BIST, US stocks, crypto, FX and gold for the panel's markets page. Free sources only: BIST is 15 minutes
late everywhere free (BIST licence), so every quote carries its own `as_of`; nothing claims "live" for BIST.

- **Decision: handlers read the hub snapshot.** `hub.py` keeps one in-memory snapshot per feed (bist, abd, kripto,
  doviz). A request marks interest; a missing or expired snapshot starts one shared refresh (single flight) and the
  request waits for it at most 4 s, otherwise it answers the older data with `stale=true` (also after a failed
  refresh). Pollers are asyncio tasks inside the hub, started by the first read, sleeping the feed's age limit
  between refreshes and stopping after 3 idle minutes; an idle panel makes no outbound call. The hub is made lazily
  per app (`runtime.markets_of`, from an async dependency so it is built once) and closed by the markets router's
  lifespan. It is per process: run one uvicorn worker. A refresh that leaves out quotes it answered before serves
  them with `stale=true` and their own time (never re-stamped), dropping them after max(3 × age limit, 30 min).
  Handlers take no `Conn`: each database step borrows a pooled connection and returns it before any provider wait.
- **Feeds** (`feeds.py`): Yahoo v7 quote with cookie + crumb (`yahoo_quote.py`; one refresh on 401, a failed crumb
  waits 5 min), all ~630 BIST shares + XU100/XU030 in one call, 30 s open / 15 min closed; ~50 US names + SPX, NDX,
  DJI (+ US symbols opened from search or watched), 15 s open / 60 s pre-post / 5 min closed; Binance
  `ticker/24hr` for 30 coins, 5 s; Yahoo rates + `GC=F` and gold-api XAU, 15 s while FX trades. A failed v7 quote
  falls back to a budgeted v7 spark rotation (bist 3, abd 2, doviz 1 chunks of 20 a round, longest-unasked first);
  refused after a fresh crumb, v7 quote rests 20 min and the Yahoo feeds poll at most every 60 s (≤ 6 Yahoo
  calls/min). One request at a time per provider (`net.py`); a 429 or Binance 418 cools it down 60 s doubling to
  30 min (a longer `Retry-After` wins; a success resets); no redirects followed, bodies capped at 8 MB.
- **Gram altın** = XAU spot × USD/TRY ÷ 31.1034768 (`gold.py`); its day change carries `GC=F`'s and the dollar's.
  Gold charts come from Binance PAXG pairs (24/7, may drift a little from spot).
- **Market state** comes from the clock (`sessions.py`): BIST calendar 10:00–18:10 (12:30 half days), US by
  America/New_York (DST-safe, NYSE holidays 2026–2028 from nyse.com; later years log a warning), FX Sunday 17:00 –
  Friday 17:00 New York, crypto `always`.
- **Database side** (`bist.py`): names/sectors (`issuer_profiles` ∪ `issuers`), market cap (latest İş Yatırım
  `mcap_try`), measures (active `restricted_securities` kinds → badges), KAPtan marks (pending card, today's
  non-noise disclosures, held), chart events (≤ 60 non-noise disclosures in range).
- **Watch:** a BIST star is the company watchlist (`companies/watch.py`); everything else is `core.market_watch`
  (≤ 50, audited `market_watch.added|removed`). Changes take a transaction advisory lock per table and insert with
  `ON CONFLICT DO NOTHING RETURNING` (a double star = one row, one record). Watched items never 404 for a provider's
  sake; a symbol only a provider can confirm answers 503 `provider_unavailable` when it cannot.
- **Caches:** charts 1 min (1g) / 15 min (1h) / 1 h; sparklines 5 min; search 1 day; single quotes 1 min.
- **Offline:** `PRICES_LIVE=false` → no client, no outbound call (prices null, `stale=false`); the e2e harness
  installs in-process fakes (`tests/harness/outside.py`, `FakeMarkets`) through `markets.net.fake_client`.

## Kurumlar ne diyor? (`kaptan.opinions`, `/api/v1/markets/opinions*`, migration 0044)

What brokerage houses published about a share: label, price target, date, link. Private, single-user view only (the
sources' terms forbid redistribution; never on the landing page, Telegram or a shared screen).

- **Sources, once a day** (`jobs.py`, scheduler `opinions_bist` 19:30 trading days, `opinions_us` 07:30 Tue–Sat):
  İş Yatırım "takip listesi" (6 sector pages; rating/target/date + the state 1 week, 1 month, 3 months ago);
  hedeffiyat.com.tr (home page + share pages of watched/held shares that are new, have a new entry or were read a
  week ago, ≤ 60, 3 s apart; İş Yatırım's cards there are dropped); Yahoo `quoteSummary` consensus for `.IS`
  (covered ∪ watched ∪ held, ≤ 120) and for the US list (curated catalog minus funds ∪ watched; consensus +
  upgrade/downgrade history of 24 months) and Yahoo daily spark for the new US rows' close of that day. Requests go
  through the markets' `Net` + a per-site gap (`fetch.py`); `PRICES_LIVE=false` → nothing is fetched.
- **Storage:** `core.analyst_opinion` append-only by content hash (source, house, share, day, label, target);
  a re-read only moves `last_seen_at`. `core.analyst_consensus` one row per source/share/day. No person's names,
  no report text, no PDFs.
- **Normalisation** (`normalise.py`): raw label kept, class olumlu/notr/olumsuz/gorus_yok; change = class first,
  then target, then the source's own word (Yahoo `action`); without a previous state on the page, the house's
  previous stored row. Data quality: unknown label, future date, target ≤ 0, target ÷ price outside 0.2–5 →
  `dq_flag` (stored, never shown); "no opinion" labels carry no target.
- **Reads** (`reads.py`): database only; "o günkü fiyat" = stored US close or KAPtan's BIST close of that day
  (prices_daily, ≤ 6 days back); `old` after 365 days; `summary_tr` = fixed template with arrows (`summary.py`).
- **By hand:** `uv run python -m kaptan.opinions refresh [--market bist|abd] [--dry-run]`.
- **Offline / e2e:** synthetic pages in `tests/fixtures/opinions/` answered by `FakeOpinions`
  (`tests/harness/outside.py`); seeded rows in `tests/harness/opinion_seed.py`.

## Open (needs something from outside)

A real broker adapter (orders stay manual by design), a hosted deployment (free hosting only, runs on the person's
PC), the human-labelled golden sets, LangSmith, EVDS macro series.
