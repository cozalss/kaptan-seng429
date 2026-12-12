import { MarketCode } from "@/lib/domain/markets";
import {
  MAX_OPINIONS,
  OpinionChangeFilter,
  OpinionSegment,
  type Consensus,
  type Opinion,
  type OpinionChange,
  type OpinionRating,
  type OpinionSource,
  type OpinionsQuery,
  type StockOpinions,
} from "@/lib/domain/opinions";
import { isOld, templateSummary } from "@/lib/opinions/words";
import { sortByDate } from "@/lib/opinions/feed";
import { ApiError, type KaptanApi } from "../types";
import type { MockCtx } from "./guard";
import { priceAt, quoteOf, tidy } from "./markets-series";
import { findInstrument, US_SHARES, type Instrument } from "./markets-universe";

/**
 * The test double of "Kurumlar ne diyor?" (GET /markets/opinions*). Every share and institution is made up
 * (PANEL-CONTRACT §5); only the three sources keep their names, as the page names them. Dates are counted back from
 * the double's clock, targets from the double's own price on that day, so "o gün" and "bugün" agree with Piyasalar.
 * A browser test may set `kaptan-mock-opinions` in localStorage: `{"failing": true}` makes every answer fail,
 * `{"empty": true}` makes the double hold nothing yet.
 */
export const OPINIONS_SEED_KEY = "kaptan-mock-opinions";

export interface OpinionsSeed {
  failing?: boolean;
  empty?: boolean;
}

export function readOpinionsSeed(): OpinionsSeed {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(OPINIONS_SEED_KEY);
    return raw ? (JSON.parse(raw) as OpinionsSeed) : {};
  } catch {
    return {};
  }
}

const DAY_MS = 86_400_000;
const DEFAULT_LIMIT = 100;
const MSG_DOWN = "Kurum görüşlerini şu an getiremedim.";

const URLS: Readonly<Record<OpinionSource, (code: string) => string>> = {
  isyatirim: () => "https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/Takip-Listesi.aspx",
  hedeffiyat: (code) => `https://www.hedeffiyat.com.tr/senet/${code.toLowerCase()}`,
  yahoo: (code) => `https://finance.yahoo.com/quote/${code}/analysis`,
};

/** [segment, code, source, institution, raw label, class, prior label, target ×, prior target ×, days ago, change] */
type Spec = readonly [OpinionSegment, string, OpinionSource, string, string, OpinionRating, string | null, number | null, number | null, number, OpinionChange | null];

const US = (i: number) => US_SHARES[i]?.code ?? "FRZR";
const IS = "İş Yatırım";

const SPECS: readonly Spec[] = [
  ["bist", "KRGCL", "isyatirim", IS, "AL", "olumlu", "AL", 1.32, 1.18, 2, "up"],
  ["bist", "KRGCL", "hedeffiyat", "Misal Yatırım", "Endeks Üstü Getiri", "olumlu", "Endekse Paralel", 1.25, 1.25, 6, "up"],
  ["bist", "KRGCL", "hedeffiyat", "Doğu Menkul", "TUT", "notr", "TUT", 1.08, 1.08, 40, "same"],
  ["bist", "ORNEK", "isyatirim", IS, "TUT", "notr", "AL", 1.05, 1.22, 1, "down"],
  ["bist", "ORNEK", "hedeffiyat", "Toros Yatırım", "AL", "olumlu", null, 1.4, null, 9, "init"],
  ["bist", "DMOOT", "isyatirim", IS, "AL", "olumlu", "AL", 1.18, 1.18, 3, "same"],
  ["bist", "DMOOT", "hedeffiyat", "Koru Menkul Değerler", "SAT", "olumsuz", "TUT", 0.85, 0.97, 14, "down"],
  ["bist", "MSLHV", "isyatirim", IS, "AL", "olumlu", "AL", 1.45, 1.3, 5, "up"],
  ["bist", "FRZBN", "isyatirim", IS, "Ö.Y.", "gorus_yok", null, null, null, 20, null],
  ["bist", "FRZBN", "hedeffiyat", "Farazi Yatırım", "AL", "olumlu", null, 1.36, null, 25, "init"],
  ["bist", "TMSPZ", "isyatirim", IS, "AL", "olumlu", "AL", 1.22, 1.22, 18, "same"],
  ["bist", "TMSPZ", "hedeffiyat", "Misal Menkul", "Endeks Altı Getiri", "olumsuz", null, 0.9, null, 420, null],
  ["bist", "ORNCM", "isyatirim", IS, "TUT", "notr", "SAT", 1.1, 0.95, 11, "up"],
  ["bist", "KRGTK", "hedeffiyat", "Misal Yatırım", "AL", "olumlu", "AL", 1.5, 1.35, 28, "up"],
  ["bist", "KRGTK", "isyatirim", IS, "AL", "olumlu", "AL", 1.3, 1.3, 45, "same"],
  ["bist", "DMOEN", "hedeffiyat", "Doğu Menkul", "TUT", "notr", null, 1.02, null, 400, null],
  ["abd", US(0), "yahoo", "Farazi Capital", "Overweight", "olumlu", "Equal-Weight", 1.18, 1.05, 1, "up"],
  ["abd", US(0), "yahoo", "Misal Partners", "Buy", "olumlu", "Buy", 1.25, 1.25, 4, "same"],
  ["abd", US(1), "yahoo", "Toros Securities", "Hold", "notr", "Buy", 1.02, 1.2, 2, "down"],
  ["abd", US(2), "yahoo", "Koru Research", "Outperform", "olumlu", null, 1.3, null, 7, "init"],
  ["abd", US(3), "yahoo", "Farazi Capital", "Underweight", "olumsuz", "Equal-Weight", 0.8, 0.95, 15, "down"],
  ["abd", US(4), "yahoo", "Toros Securities", "Strong Buy", "olumlu", "Buy", 1.4, 1.3, 26, "up"],
  ["abd", US(1), "yahoo", "Koru Research", "Neutral", "notr", null, 1.05, null, 380, null],
];

/** The shares that also carry consensus counts: [segment, code, sources]. */
const CONSENSUS: ReadonlyArray<readonly [OpinionSegment, string, readonly Consensus["source"][]]> = [
  ["bist", "KRGCL", ["yahoo", "hedeffiyat"]],
  ["bist", "ORNEK", ["hedeffiyat"]],
  ["bist", "DMOOT", ["yahoo", "hedeffiyat"]],
  ["bist", "MSLHV", ["yahoo"]],
  ["abd", US(0), ["yahoo"]],
  ["abd", US(1), ["yahoo"]],
];

const istanbulDay = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
const round2 = (v: number) => Math.round(v * 100) / 100;
/** A day's close: 18:00 Istanbul. */
const closeMs = (day: string) => Date.parse(`${day}T15:00:00Z`);

function opinionOf(spec: Spec, nowMs: number): Opinion | null {
  const [segment, code, source, institution, rating_raw, rating, prior_rating_raw, mult, priorMult, daysAgo, change] = spec;
  const inst = findInstrument(segment, code);
  if (!inst) return null;
  const date = istanbulDay(nowMs - daysAgo * DAY_MS);
  const price_on_date = tidy(inst, priceAt(inst, closeMs(date)));
  const draft: Opinion = {
    segment,
    code,
    name: inst.name,
    source,
    institution,
    rating_raw,
    rating,
    target: mult === null ? null : round2(price_on_date * mult),
    currency: inst.currency,
    date,
    price_on_date,
    prior_rating_raw,
    prior_target: priorMult === null ? null : round2(price_on_date * priorMult),
    change,
    url: URLS[source](code),
    old: false,
    summary_tr: "",
  };
  return { ...draft, old: isOld(draft, nowMs), summary_tr: templateSummary(draft) };
}

function hashOf(code: string): number {
  let h = 7;
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return h;
}

function consensusOf(inst: Instrument, source: Consensus["source"], price: number | null, nowMs: number): Consensus {
  const h = hashOf(`${source}${inst.code}`);
  const count = 6 + (h % 10);
  const negative = h % 3 === 0 ? 1 : 0;
  const neutral = 1 + (h % 4);
  const mid = price === null ? null : round2(price * (1.12 + (h % 20) / 100));
  return {
    source,
    as_of: istanbulDay(nowMs - DAY_MS),
    count,
    positive: count - neutral - negative,
    neutral,
    negative,
    target_low: mid === null ? null : round2(mid * 0.78),
    target_mid: mid,
    target_high: mid === null ? null : round2(mid * 1.27),
    currency: inst.currency,
  };
}

function check<T>(r: { success: true; data: T } | { success: false }, msg: string): T {
  if (!r.success) throw new ApiError(422, "validation", msg);
  return r.data;
}

type OpinionsApi = Pick<KaptanApi, "opinionsFeed" | "opinionsFor">;

export function createOpinions(ctx: MockCtx, seed: OpinionsSeed = readOpinionsSeed()): OpinionsApi {
  const { me, ok } = ctx;
  const nowMs = () => Date.parse(ctx.now());
  const all = (now: number): Opinion[] => (seed.empty ? [] : sortByDate(SPECS.flatMap((s) => opinionOf(s, now) ?? [])));
  const failIfDown = () => {
    if (seed.failing) throw new ApiError(503, "unavailable", MSG_DOWN);
  };

  return {
    async opinionsFeed(query: OpinionsQuery) {
      me();
      const market = check(OpinionSegment.safeParse(query.market), "Piyasa bist ya da abd olmalı.");
      const change = check(OpinionChangeFilter.safeParse(query.change ?? "all"), "Değişim all, up ya da down olmalı.");
      const limit = query.limit ?? DEFAULT_LIMIT;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_OPINIONS) throw new ApiError(422, "validation", `Satır sayısı 1–${MAX_OPINIONS} olmalı.`);
      failIfDown();
      const now = nowMs();
      const items = all(now).filter((o) => o.segment === market && (change === "all" || o.change === change));
      const newest = items[0]?.date;
      // BIST is read after the 19:30 close, the US at 07:30 the next morning (Istanbul).
      const updated_at = seed.empty || !newest ? null : market === "bist" ? `${newest}T16:30:00.000Z` : `${istanbulDay(now)}T04:30:00.000Z`;
      return ok({ updated_at, items: items.slice(0, limit) }, 120);
    },

    async opinionsFor(segment: OpinionSegment, code: string): Promise<StockOpinions> {
      me();
      const seg = check(OpinionSegment.safeParse(segment), "Piyasa bist ya da abd olmalı.");
      const c = check(MarketCode.safeParse(code), "Sembol 1–10 büyük harf, rakam ya da tire olmalı.");
      failIfDown();
      const now = nowMs();
      const inst = findInstrument(seg, c);
      if (!inst) return ok({ code: c, name: c, price: null, currency: seg === "abd" ? "USD" : "TRY", consensus: [], opinions: [] }, 90);
      const price = quoteOf(inst, now, { watched: false, kaptan: null }).price;
      const sources = seed.empty ? [] : (CONSENSUS.find(([s, k]) => s === seg && k === c)?.[2] ?? []);
      return ok(
        {
          code: c,
          name: inst.name,
          price,
          currency: inst.currency,
          consensus: sources.map((s) => consensusOf(inst, s, price, now)),
          opinions: all(now).filter((o) => o.segment === seg && o.code === c),
        },
        90,
      );
    },
  };
}
