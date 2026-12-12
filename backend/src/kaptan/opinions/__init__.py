"""Kurumlar ne diyor?: what brokerage houses published about a share (label, price target, date), fields only.

Sources (once a day, the page never fetches on view):
- BIST: İş Yatırım's "takip listesi" (six sector pages; rating, target, date and the rating/target of one week, one
  month and three months ago), hedeffiyat.com.tr (several houses per share; only for watched or held shares, only
  pages with a new entry, ≤ 60 pages a day, 3 s apart) and Yahoo `quoteSummary` consensus for `.IS`.
- US: Yahoo `quoteSummary` (consensus counts and targets, upgrade/downgrade history of the last 24 months) for the
  curated US list (`kaptan.markets.catalog`) and the watched US symbols; the daily closes for "o günkü fiyat" come
  from Yahoo spark (20 symbols a call).

Stored (`store.py`): `core.analyst_opinion` (append-only, one row per content hash) and `core.analyst_consensus`
(one row per source, share and day). Never stored: people's names, report prose, PDFs. The summary line is a fixed
template over the fields (`summary.py`). Data-quality checks (`normalise.py`) hide a row instead of showing it.

    uv run python -m kaptan.opinions refresh [--market bist|abd]   # run the jobs once (needs PRICES_LIVE=true)
"""
