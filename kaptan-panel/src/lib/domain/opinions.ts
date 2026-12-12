import { z } from "zod";
import { IsoDate, IsoDateTime } from "./common";
import { MarketCode, MarketCurrency } from "./markets";

/**
 * "Kurumlar ne diyor?" (GET /markets/opinions*): what brokerage houses published about a share — their label, their
 * price target and the day they said it. Mirrored in backend/src/kaptan/domain/schemas/opinions.py. Fields and a link
 * only: no person's name, no report text. Sources are never averaged together; every row names its own.
 */

/** The two markets that have institution opinions: Borsa İstanbul and the US. */
export const OPINION_SEGMENTS = ["bist", "abd"] as const;
export const OpinionSegment = z.enum(OPINION_SEGMENTS);
export type OpinionSegment = z.infer<typeof OpinionSegment>;

/** Where a row was read: İş Yatırım's follow list, hedeffiyat.com.tr, or Yahoo Finance. */
export const OPINION_SOURCES = ["isyatirim", "hedeffiyat", "yahoo"] as const;
export const OpinionSource = z.enum(OPINION_SOURCES);
export type OpinionSource = z.infer<typeof OpinionSource>;

/** The institution's raw label, sorted into four plain classes (the raw label is always kept and shown). */
export const OPINION_RATINGS = ["olumlu", "notr", "olumsuz", "gorus_yok"] as const;
export const OpinionRating = z.enum(OPINION_RATINGS);
export type OpinionRating = z.infer<typeof OpinionRating>;

/** Against the institution's previous opinion: raised, lowered, its first one, or unchanged. */
export const OPINION_CHANGES = ["up", "down", "init", "same"] as const;
export const OpinionChange = z.enum(OPINION_CHANGES);
export type OpinionChange = z.infer<typeof OpinionChange>;

/** The feed's `change` filter: every row, only the raised ones, only the lowered ones. */
export const OPINION_CHANGE_FILTERS = ["all", "up", "down"] as const;
export const OpinionChangeFilter = z.enum(OPINION_CHANGE_FILTERS);
export type OpinionChangeFilter = z.infer<typeof OpinionChangeFilter>;

/** The feed's `limit` (1–200). */
export const MAX_OPINIONS = 200;

export const Opinion = z.object({
  segment: OpinionSegment,
  code: MarketCode,
  name: z.string(),
  source: OpinionSource,
  /** The brokerage house ("İş Yatırım", a house hedeffiyat or Yahoo lists). Never a person. */
  institution: z.string(),
  /** The label as the institution wrote it ("AL", "Endeks Üstü Getiri", "Overweight"). */
  rating_raw: z.string(),
  rating: OpinionRating,
  /** The price target; null when the institution gives none (e.g. "Ö.Y."). */
  target: z.number().nullable(),
  currency: MarketCurrency,
  /** The day the institution published it. */
  date: IsoDate,
  /** The closing price on that day, from KAPtan's own prices; null when unknown. */
  price_on_date: z.number().nullable(),
  prior_rating_raw: z.string().nullable(),
  prior_target: z.number().nullable(),
  change: OpinionChange.nullable(),
  /** The source page (opened in a new tab). */
  url: z.string(),
  /** Older than twelve months: shown muted, with a note that the institution may not have renewed it. */
  old: z.boolean(),
  /** One fixed-template Turkish sentence built from the fields (never a paraphrase of a report). */
  summary_tr: z.string(),
});
export type Opinion = z.infer<typeof Opinion>;

/** One source's count of opinions and spread of targets for a share, as of a day. */
export const CONSENSUS_SOURCES = ["yahoo", "hedeffiyat"] as const;
export const ConsensusSource = z.enum(CONSENSUS_SOURCES);
export type ConsensusSource = z.infer<typeof ConsensusSource>;

export const Consensus = z.object({
  source: ConsensusSource,
  as_of: IsoDate,
  count: z.number().int().nonnegative(),
  positive: z.number().int().nonnegative(),
  neutral: z.number().int().nonnegative(),
  negative: z.number().int().nonnegative(),
  target_low: z.number().nullable(),
  target_mid: z.number().nullable(),
  target_high: z.number().nullable(),
  currency: MarketCurrency,
});
export type Consensus = z.infer<typeof Consensus>;

/** GET /markets/opinions?market=&change=&limit=: newest first. `updated_at` null = nothing collected yet. */
export const OpinionsFeed = z.object({
  updated_at: IsoDateTime.nullable(),
  items: z.array(Opinion),
});
export type OpinionsFeed = z.infer<typeof OpinionsFeed>;

/** GET /markets/opinions/{segment}/{code}: one share; empty lists when no institution covers it. */
export const StockOpinions = z.object({
  code: MarketCode,
  name: z.string(),
  price: z.number().nullable(),
  currency: MarketCurrency,
  consensus: z.array(Consensus),
  opinions: z.array(Opinion),
});
export type StockOpinions = z.infer<typeof StockOpinions>;

/** The feed's query; `change` defaults to "all", `limit` to the server's own default. */
export interface OpinionsQuery {
  market: OpinionSegment;
  change?: OpinionChangeFilter;
  limit?: number;
}
