import { z } from "zod";
import { EventType, IsoDateTime } from "./common";

/**
 * Piyasalar (GET /markets/*): BIST, US stocks, crypto, FX and gold, read-only. Mirrored in
 * backend/src/kaptan/domain/schemas/markets.py. Every price carries its own `as_of` (the market time it traded at);
 * the panel never claims "canlı" for BIST and never invents a number: a missing value is null.
 */

/** Where an instrument lives. `endeks` = an index (XU100, XU030, SPX, NDX, DJI): shown in its market's tab. */
export const MARKET_SEGMENTS = ["bist", "abd", "kripto", "doviz", "endeks"] as const;
export const MarketSegment = z.enum(MARKET_SEGMENTS);
export type MarketSegment = z.infer<typeof MarketSegment>;

/** The list tabs (the URL slug): the watch list plus the four markets. */
export const MARKET_LIST_SEGMENTS = ["izlediklerim", "bist", "abd", "kripto", "doviz"] as const;
export const MarketListSegment = z.enum(MARKET_LIST_SEGMENTS);
export type MarketListSegment = z.infer<typeof MarketListSegment>;

/** A symbol in any market (THYAO, BRK-B, BTC, USDTRY, ALTIN, XU100, SPX). Not `Ticker`, which is BIST-only. */
export const MARKET_CODE_RE = /^[A-Z0-9-]{1,10}$/;
export const MarketCode = z.string().regex(MARKET_CODE_RE, "market_code");
export type MarketCode = z.infer<typeof MarketCode>;

/**
 * Is the instrument's market trading: open, closed, before the open / after the close (US), or always (crypto).
 * Named `MarketPhase` in the panel because `MarketState` already names the home strip's open/closed object (agenda.ts).
 */
export const MARKET_PHASES = ["open", "closed", "pre", "post", "always"] as const;
export const MarketPhase = z.enum(MARKET_PHASES);
export type MarketPhase = z.infer<typeof MarketPhase>;

export const MarketCurrency = z.enum(["TRY", "USD"]);
export type MarketCurrency = z.infer<typeof MarketCurrency>;

/** An active SPK / VBTS measure on a BIST share ("tedbir rozeti"). The words come from the API. */
export const MARKET_BADGE_KINDS = ["tedbir", "brut_takas", "aciga_satis_yasak", "kredili_yasak", "tek_fiyat", "durdurma"] as const;
export const MarketBadgeKind = z.enum(MARKET_BADGE_KINDS);
export type MarketBadgeKind = z.infer<typeof MarketBadgeKind>;
export const MarketBadge = z.object({ kind: MarketBadgeKind, label_tr: z.string() });
export type MarketBadge = z.infer<typeof MarketBadge>;

/** What KAPtan knows about a BIST share: a proposal waiting, KAP disclosures today, you hold it. */
export const KaptanMarks = z.object({
  pending_proposal: z.boolean(),
  kap_today: z.number().int().nonnegative(),
  held: z.boolean(),
});
export type KaptanMarks = z.infer<typeof KaptanMarks>;

export const MarketQuote = z.object({
  segment: MarketSegment,
  code: MarketCode,
  name: z.string(),
  currency: MarketCurrency,
  price: z.number().nullable(),
  /** The move since the previous close, in `currency` (crypto: since 24 hours ago). */
  change: z.number().nullable(),
  /** The same move in percent points: 1.05 = %1,05. */
  change_pct: z.number().nullable(),
  day_high: z.number().nullable(),
  day_low: z.number().nullable(),
  /** Units traded (adet). */
  volume: z.number().nullable(),
  /** Money traded, in `currency`. */
  turnover: z.number().nullable(),
  year_high: z.number().nullable(),
  year_low: z.number().nullable(),
  market_cap: z.number().nullable(),
  /** The market time of the price (not when it was fetched). */
  as_of: IsoDateTime.nullable(),
  market_state: MarketPhase,
  sector: z.string().nullable(),
  badges: z.array(MarketBadge),
  /** BIST shares only; null everywhere else. */
  kaptan: KaptanMarks.nullable(),
  watched: z.boolean(),
});
export type MarketQuote = z.infer<typeof MarketQuote>;

/** GET /markets/overview: the header strip (XU100, SPX, NDX, BTC, USDTRY, ALTIN). */
export const MarketOverview = z.object({
  items: z.array(MarketQuote),
  updated_at: IsoDateTime,
});
export type MarketOverview = z.infer<typeof MarketOverview>;

/** GET /markets/list?segment=: one tab. `stale` = the last refresh failed and older prices are shown. */
export const MarketList = z.object({
  segment: MarketListSegment,
  items: z.array(MarketQuote),
  updated_at: IsoDateTime,
  stale: z.boolean(),
});
export type MarketList = z.infer<typeof MarketList>;

/** GET /markets/sparklines?ids=bist:THYAO,abd:AAPL (at most 40): the current or last day's closes, oldest first. */
export const MAX_SPARKLINE_IDS = 40;
export const MarketSparklines = z.object({
  series: z.record(z.string(), z.array(z.number())),
});
export type MarketSparklines = z.infer<typeof MarketSparklines>;

/** The detail chart's ranges, as Midas writes them: 1G 1H 1A 3A 1Y 5Y. */
export const CHART_RANGES = ["1g", "1h", "1a", "3a", "1y", "5y"] as const;
export const ChartRange = z.enum(CHART_RANGES);
export type ChartRange = z.infer<typeof ChartRange>;

export const ChartPoint = z.object({ t: IsoDateTime, v: z.number() });
export type ChartPoint = z.infer<typeof ChartPoint>;

/** A KAP disclosure of the share inside the range (noise left out), with what KAPtan thought it was. */
export const ChartEvent = z.object({
  t: IsoDateTime,
  disclosure_index: z.number().int(),
  title: z.string(),
  event_type: EventType.nullable(),
});
export type ChartEvent = z.infer<typeof ChartEvent>;

/** GET /markets/chart/{segment}/{code}?range=: points oldest first; events only for BIST shares (≤ 60). */
export const MarketChart = z.object({
  range: ChartRange,
  currency: MarketCurrency,
  prev_close: z.number().nullable(),
  points: z.array(ChartPoint),
  events: z.array(ChartEvent),
});
export type MarketChart = z.infer<typeof MarketChart>;

export const HeatmapItem = z.object({
  code: MarketCode,
  name: z.string(),
  market_cap: z.number(),
  change_pct: z.number().nullable(),
});
export type HeatmapItem = z.infer<typeof HeatmapItem>;

export const HeatmapSector = z.object({ name: z.string(), items: z.array(HeatmapItem) });
export type HeatmapSector = z.infer<typeof HeatmapSector>;

/** GET /markets/heatmap: BIST shares with a known market value, by sector ("Diğer" when unknown). */
export const MarketHeatmap = z.object({
  updated_at: IsoDateTime,
  sectors: z.array(HeatmapSector),
});
export type MarketHeatmap = z.infer<typeof MarketHeatmap>;

export const MarketSearchHit = z.object({
  segment: MarketSegment,
  code: MarketCode,
  name: z.string(),
  /** "Borsa İstanbul", "Nasdaq", "Kripto"…: where it trades, in words. */
  exchange_tr: z.string(),
});
export type MarketSearchHit = z.infer<typeof MarketSearchHit>;

/** GET /markets/search?q= (1–40 characters): at most 12, BIST first. */
export const MARKET_SEARCH_MAX_Q = 40;
export const MarketSearch = z.object({ results: z.array(MarketSearchHit) });
export type MarketSearch = z.infer<typeof MarketSearch>;

export const MarketWatchKey = z.object({ segment: MarketSegment, code: MarketCode });
export type MarketWatchKey = z.infer<typeof MarketWatchKey>;

/** PUT / DELETE /markets/watch/{segment}/{code}: the whole watch list after the change. */
export const MarketWatchList = z.object({ items: z.array(MarketWatchKey) });
export type MarketWatchList = z.infer<typeof MarketWatchList>;

/** "bist:THYAO": the key of one instrument in sparkline requests and answers. */
export function marketKey(q: { segment: MarketSegment; code: string }): string {
  return `${q.segment}:${q.code}`;
}
