import type { z } from "zod";
import {
  ChartRange,
  MarketCode,
  MarketListSegment,
  MarketSegment,
  MARKET_SEARCH_MAX_Q,
  MAX_SPARKLINE_IDS,
  type HeatmapSector,
  type KaptanMarks,
  type MarketQuote,
  type MarketSearchHit,
  type MarketWatchKey,
  type MarketWatchList,
} from "@/lib/domain/markets";
import { MAX_WATCHED } from "@/lib/domain/company";
import { rankCompany } from "@/lib/company/fold";
import { CLOCK_ANCHOR_MS } from "@/mocks/clock";
import { ApiError, type KaptanApi } from "../types";
import { userActor, type MockCtx } from "./guard";
import { istanbulParts } from "./markets-clock";
import { chartPoints, prevCloseOf, quoteOf, sparkOf } from "./markets-series";
import { ALL_INSTRUMENTS, BIST_SHARES, findInstrument, OVERVIEW_KEYS, SEGMENT_INSTRUMENTS, type Instrument } from "./markets-universe";
import { marketWatchOf, MAX_MARKET_WATCH, saveMarketWatch, SEED_MARKET_WATCH } from "./markets-watch";
import * as sel from "./selectors";

/**
 * The test double of Piyasalar (GET /markets/*). A browser test may set `kaptan-mock-markets` in localStorage before
 * the first load: `at` moves the markets' clock (a Sunday shows every market but crypto closed), `stale` marks the
 * lists as old, `failing` makes the lists and the strip fail, `watch` replaces the seeded non-BIST stars.
 */
export const MARKETS_SEED_KEY = "kaptan-mock-markets";

export interface MarketsSeed {
  at?: string;
  stale?: boolean;
  failing?: boolean;
  watch?: MarketWatchKey[];
}

export function readMarketsSeed(): MarketsSeed {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(MARKETS_SEED_KEY);
    return raw ? (JSON.parse(raw) as MarketsSeed) : {};
  } catch {
    return {};
  }
}

const MSG_DOWN = "Fiyatları şu an getiremedim.";
const MSG_NOT_FOUND = "Bu sembolü bulamadım.";
const MSG_FULL_BIST = `İzleme listen dolu (${MAX_WATCHED} şirket). Birini çıkar, sonra ekle.`;
const MSG_FULL = `İzleme listen dolu (${MAX_MARKET_WATCH}). Birini çıkarınca yenisini ekleyebilirsin.`;
const MAX_EVENTS = 60;
const STALE_LAG_MS = 40 * 60_000;
const MAX_HITS = 12;

const EXCHANGE: Readonly<Record<Instrument["venue"], string>> = { bist: "Borsa İstanbul", abd: "ABD borsası", kripto: "Kripto", doviz: "Döviz ve altın" };
const VENUE_ORDER: readonly Instrument["venue"][] = ["bist", "abd", "kripto", "doviz"];

function check<T>(schema: z.ZodType<T>, value: unknown, msg: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ApiError(422, "validation", msg);
  return r.data;
}

function instrumentOr404(segment: unknown, code: unknown): Instrument {
  const seg = check(MarketSegment, segment, "Piyasa türü tanınmadı.");
  const c = check(MarketCode, code, "Sembol 1–10 büyük harf, rakam ya da tire olmalı.");
  const inst = findInstrument(seg, c);
  if (!inst) throw new ApiError(404, "not_found", MSG_NOT_FOUND);
  return inst;
}

type MarketsApi = Pick<
  KaptanApi,
  "marketsOverview" | "marketsList" | "marketsSparklines" | "marketsQuote" | "marketsChart" | "marketsHeatmap" | "marketsSearch" | "marketsWatch" | "marketsUnwatch"
>;

export function createMarkets(ctx: MockCtx, seed: MarketsSeed = readMarketsSeed()): MarketsApi {
  const { db, me, ok } = ctx;
  const nowMs = () => (seed.at ? Date.parse(seed.at) + Math.max(0, Date.parse(ctx.now()) - CLOCK_ANCHOR_MS) : Date.parse(ctx.now()));
  const others = () => marketWatchOf(db, seed.watch ?? SEED_MARKET_WATCH);
  const isWatched = (i: Instrument) => (i.segment === "bist" ? db.snapshot.watchlist.includes(i.code) : others().some((w) => w.segment === i.segment && w.code === i.code));
  const watchList = (): MarketWatchList => ({ items: [...db.snapshot.watchlist.map((code) => ({ segment: "bist" as const, code })), ...others()] });

  /** KAPtan's marks for every BIST share, read once per answer. */
  const marksFor = (now: number): ((code: string) => KaptanMarks) => {
    const s = db.snapshot;
    const pending = new Set(sel.approvalCards(s).filter((c) => c.status === "pending").map((c) => c.ticker));
    const today = istanbulParts(now).day;
    const kap = new Map<string, number>();
    for (const d of sel.visibleDisclosures(s)) {
      if (d.is_noise || istanbulParts(Date.parse(d.published_at)).day !== today) continue;
      for (const c of d.stock_codes) kap.set(c, (kap.get(c) ?? 0) + 1);
    }
    const held = new Set(sel.positions(s).map((p) => p.ticker));
    return (code) => ({ pending_proposal: pending.has(code), kap_today: kap.get(code) ?? 0, held: held.has(code) });
  };
  const quotes = (items: readonly Instrument[], lagMs = 0): MarketQuote[] => {
    const now = nowMs() - lagMs;
    const marks = marksFor(now);
    return items.map((i) => quoteOf(i, now, { watched: isWatched(i), kaptan: i.segment === "bist" ? marks(i.code) : null }));
  };
  const failIfDown = () => {
    if (seed.failing) throw new ApiError(503, "unavailable", MSG_DOWN);
  };
  const watchedInstruments = (): Instrument[] => {
    const bist = db.snapshot.watchlist.flatMap((code) => findInstrument("bist", code) ?? []);
    return [...bist, ...others().flatMap((w) => findInstrument(w.segment, w.code) ?? [])];
  };

  return {
    async marketsOverview() {
      me();
      failIfDown();
      const items = quotes(OVERVIEW_KEYS.flatMap(([s, c]) => findInstrument(s, c) ?? []));
      return ok({ items, updated_at: new Date(nowMs()).toISOString() }, 80);
    },

    async marketsList(segment) {
      me();
      const seg = check(MarketListSegment, segment, "Piyasa türü tanınmadı.");
      failIfDown();
      // Old prices are old: a stale list is the one KAPtan last managed to read, STALE_LAG_MS ago.
      const items = quotes(seg === "izlediklerim" ? watchedInstruments() : SEGMENT_INSTRUMENTS[seg], seed.stale ? STALE_LAG_MS : 0);
      return ok({ segment: seg, items, updated_at: new Date(nowMs()).toISOString(), stale: Boolean(seed.stale) }, 120);
    },

    async marketsSparklines(ids) {
      me();
      if (ids.length === 0 || ids.length > MAX_SPARKLINE_IDS) throw new ApiError(422, "validation", `Bir seferde 1 ile ${MAX_SPARKLINE_IDS} arası sembol sorulabilir.`);
      const now = nowMs();
      const series: Record<string, number[]> = {};
      for (const id of ids) {
        const [segment, code] = id.split(":");
        const seg = MarketSegment.safeParse(segment);
        const inst = seg.success && code ? findInstrument(seg.data, code) : null;
        series[id] = inst ? sparkOf(inst, now) : [];
      }
      return ok({ series }, 90);
    },

    async marketsQuote(segment, code) {
      me();
      const inst = instrumentOr404(segment, code);
      return ok(quotes([inst])[0] as MarketQuote, 70);
    },

    async marketsChart(segment, code, range) {
      me();
      const inst = instrumentOr404(segment, code);
      const r = check(ChartRange, range, "Dönem tanınmadı.");
      const now = nowMs();
      const points = chartPoints(inst, now, r);
      const from = points[0] ? Date.parse(points[0].t) : now;
      const events =
        inst.segment !== "bist"
          ? []
          : sel
              .visibleDisclosures(db.snapshot)
              .filter((d) => !d.is_noise && d.stock_codes.includes(inst.code) && Date.parse(d.published_at) >= from && Date.parse(d.published_at) <= now)
              .slice(0, MAX_EVENTS)
              .map((d) => ({ t: d.published_at, disclosure_index: d.disclosure_index, title: d.subject, event_type: d.classification?.event_type ?? null }))
              .reverse();
      return ok({ range: r, currency: inst.currency, prev_close: prevCloseOf(inst, now), points, events }, 140);
    },

    async marketsHeatmap() {
      me();
      failIfDown();
      const now = nowMs();
      const bySector = new Map<string, HeatmapSector["items"]>();
      for (const q of quotes(BIST_SHARES)) {
        if (q.market_cap === null) continue;
        const name = q.sector ?? "Diğer";
        bySector.set(name, [...(bySector.get(name) ?? []), { code: q.code, name: q.name, market_cap: q.market_cap, change_pct: q.change_pct }]);
      }
      const total = (items: HeatmapSector["items"]) => items.reduce((s, i) => s + i.market_cap, 0);
      const sectors = [...bySector.entries()]
        .map(([name, items]) => ({ name, items: [...items].sort((a, b) => b.market_cap - a.market_cap) }))
        .sort((a, b) => total(b.items) - total(a.items));
      return ok({ updated_at: new Date(now).toISOString(), sectors }, 160);
    },

    async marketsSearch(q) {
      me();
      const query = q.trim();
      if (query.length < 1 || query.length > MARKET_SEARCH_MAX_Q) throw new ApiError(422, "validation", `Aramayı 1 ile ${MARKET_SEARCH_MAX_Q} harf arasında yaz.`);
      const results: MarketSearchHit[] = ALL_INSTRUMENTS.flatMap((i) => {
        const r = rankCompany(query, i.code, i.name);
        return r === null ? [] : [{ r, v: VENUE_ORDER.indexOf(i.venue), i }];
      })
        .sort((a, b) => a.v - b.v || a.r - b.r || a.i.code.localeCompare(b.i.code))
        .slice(0, MAX_HITS)
        .map(({ i }) => ({ segment: i.segment, code: i.code, name: i.name, exchange_tr: EXCHANGE[i.venue] }));
      return ok({ results }, 60);
    },

    async marketsWatch(segment, code) {
      const a = me();
      const inst = instrumentOr404(segment, code);
      if (isWatched(inst)) return ok(watchList(), 60);
      if (inst.segment === "bist") {
        if (db.snapshot.watchlist.length >= MAX_WATCHED) throw new ApiError(409, "watchlist_full", MSG_FULL_BIST);
        db.update((s) => ({ ...s, watchlist: [...s.watchlist, inst.code] }));
        db.audit(userActor(a), "watchlist.added", "watchlist", inst.code, { ticker: inst.code });
      } else {
        if (others().length >= MAX_MARKET_WATCH) throw new ApiError(409, "watchlist_full", MSG_FULL);
        saveMarketWatch(db, [...others(), { segment: inst.segment, code: inst.code }]);
        db.audit(userActor(a), "market_watch.added", "market_watch", `${inst.segment}:${inst.code}`, { segment: inst.segment, code: inst.code });
      }
      return ok(watchList(), 80);
    },

    async marketsUnwatch(segment, code) {
      const a = me();
      const inst = instrumentOr404(segment, code);
      if (!isWatched(inst)) return ok(watchList(), 60);
      if (inst.segment === "bist") {
        db.update((s) => ({ ...s, watchlist: s.watchlist.filter((t) => t !== inst.code) }));
        db.audit(userActor(a), "watchlist.removed", "watchlist", inst.code, { ticker: inst.code });
      } else {
        saveMarketWatch(db, others().filter((w) => !(w.segment === inst.segment && w.code === inst.code)));
        db.audit(userActor(a), "market_watch.removed", "market_watch", `${inst.segment}:${inst.code}`, { segment: inst.segment, code: inst.code });
      }
      return ok(watchList(), 80);
    },
  };
}
