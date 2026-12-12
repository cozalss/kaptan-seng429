"""Piyasalar: prices of BIST, US stocks, crypto, FX and gold for the panel's markets page.

The router (`api/routers/markets.py`) never waits on a provider for long: it reads the in-memory market hub
(`hub.py`), one snapshot per feed (bist, abd, kripto, doviz). A request marks interest; a missing or expired
snapshot triggers one shared refresh with a short wait, otherwise older data is served with `stale=true`. Pollers
run inside the hub only while someone asked in the last three minutes, so an idle panel makes no outbound call.

Providers (one request at a time each, `net.py`): Yahoo v7 quote with cookie+crumb (`yahoo_quote.py`, v7 spark in
20-symbol chunks as the fallback, `yahoo_spark.py`), Yahoo v8 chart and v1 search, Binance REST (crypto),
gold-api.com (XAU spot; gram altın = XAU × USD/TRY ÷ 31.1034768). BIST names, sectors, market caps, measures and
KAPtan's own marks come from the database (`bist.py`). `PRICES_LIVE=false` = no outbound call at all.
"""
