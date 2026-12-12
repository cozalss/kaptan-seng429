import type { ChartPoint, ChartRange, KaptanMarks, MarketQuote } from "@/lib/domain/markets";
import { addDays } from "@/lib/time";
import { dailyCloseMs, hasDailyClose, isTradingTime, istanbulParts, venueClock, type VenueClock } from "./markets-clock";
import { findInstrument, TROY_OUNCE_G, type Instrument } from "./markets-universe";

/**
 * The test double's prices: one smooth, deterministic line per instrument in absolute time (a sum of slow and quick
 * waves plus a small rough edge), so the list, the sparkline and every chart range agree with each other and the
 * price moves as the double's clock runs. Gram altın is computed from the ounce and the dollar, as the real one is.
 */
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const STEP_5M = 5 * MIN;
/** [period, size in daily moves]: from a quarter hour to five years. */
const WAVES: ReadonlyArray<readonly [number, number]> = [
  [45 * MIN, 0.15],
  [150 * MIN, 0.3],
  [9 * H, 0.45],
  [2.3 * DAY, 0.6],
  [9 * DAY, 1.1],
  [37 * DAY, 4],
  [150 * DAY, 7],
  [584 * DAY, 10],
  [1826 * DAY, 14],
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
const unit = (n: number) => ((Math.imul(n ^ (n >>> 13), 0x5bd1e995) >>> 0) % 10_000) / 10_000;

const phaseCache = new Map<string, number[]>();
function phasesOf(code: string): number[] {
  const hit = phaseCache.get(code);
  if (hit) return hit;
  const seed = hash(code);
  const out = WAVES.map((_, i) => unit(seed + i * 7919) * 2 * Math.PI);
  phaseCache.set(code, out);
  return out;
}

/** BIST 30 is most of BIST 100: it rides the same waves (its own rough edge), as the real two move together. */
const SAME_WAVES: Readonly<Record<string, string>> = { XU030: "XU100" };

function rawPrice(inst: Instrument, ms: number): number {
  const ph = phasesOf(SAME_WAVES[inst.code] ?? inst.code);
  let x = 0;
  WAVES.forEach(([period, size], i) => {
    x += size * inst.sigma * Math.sin((2 * Math.PI * ms) / period + (ph[i] ?? 0));
  });
  const slot = ms / STEP_5M;
  const s0 = Math.floor(slot);
  const seed = hash(inst.code);
  const rough = unit(seed + s0) + (unit(seed + s0 + 1) - unit(seed + s0)) * (slot - s0) - 0.5;
  return inst.base * Math.exp(x + rough * inst.sigma * 0.35);
}

/** The instrument's price at an instant (gram altın from the ounce and the dollar). */
export function priceAt(inst: Instrument, ms: number): number {
  if (inst.segment === "doviz" && inst.code === "ALTIN") {
    const ons = findInstrument("doviz", "ONS");
    const usd = findInstrument("doviz", "USDTRY");
    if (ons && usd) return (rawPrice(ons, ms) * rawPrice(usd, ms)) / TROY_OUNCE_G;
  }
  return rawPrice(inst, ms);
}

/** Rounded the way the market prints it: FX to 4 decimals, a coin under a dollar to 6 significant digits. */
export function tidy(inst: Instrument, v: number): number {
  if (inst.segment === "doviz" && inst.code !== "ALTIN" && inst.code !== "ONS") return Math.round(v * 10_000) / 10_000;
  if (Math.abs(v) < 1 && v !== 0) return Number(v.toPrecision(6));
  return Math.round(v * 100) / 100;
}

/** Every 5 minutes from `from` to `to`, `to` itself last. */
function every5m(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(from / STEP_5M) * STEP_5M; t < to; t += STEP_5M) out.push(t);
  out.push(to);
  return out;
}

const yearCache = new Map<string, [number, number]>();
function yearRange(inst: Instrument, asOfMs: number): [number, number] {
  const day = istanbulParts(asOfMs).day;
  const key = `${inst.segment}:${inst.code}:${day}`;
  const hit = yearCache.get(key);
  if (hit) return hit;
  // Every third day is close enough for a year's high and low, and keeps a 631-row list cheap.
  const closes = dailyCloses(inst, addDays(day, -365), day, 3).map((p) => p.v);
  const out: [number, number] = [tidy(inst, Math.min(...closes)), tidy(inst, Math.max(...closes))];
  yearCache.set(key, out);
  return out;
}

function dailyCloses(inst: Instrument, from: string, to: string, stepDays = 1): ChartPoint[] {
  const out: ChartPoint[] = [];
  for (let d = from; d <= to; d = addDays(d, stepDays)) {
    if (!hasDailyClose(inst.venue, d) && stepDays === 1) continue;
    const t = dailyCloseMs(inst.venue, d);
    out.push({ t: new Date(t).toISOString(), v: tidy(inst, priceAt(inst, t)) });
  }
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Share of the day's money that has traded by `asOf` (all of it once the day is over). */
function dayShare(c: VenueClock): number {
  if (c.toMs <= c.fromMs) return 1;
  return Math.min(1, Math.max(0.04, (c.asOfMs - c.fromMs) / (c.toMs - c.fromMs)));
}

export interface QuoteExtras {
  watched: boolean;
  kaptan: KaptanMarks | null;
}

export function quoteOf(inst: Instrument, nowMs: number, extras: QuoteExtras): MarketQuote {
  const c = venueClock(inst.venue, nowMs);
  const blank = { change: null, change_pct: null, day_high: null, day_low: null, volume: null, turnover: null, year_high: null, year_low: null, market_cap: null };
  const head = { segment: inst.segment, code: inst.code, name: inst.name, currency: inst.currency, market_state: c.phase, sector: inst.sector, badges: [...inst.badges], ...extras };
  if (inst.silent) return { ...head, ...blank, price: null, as_of: null };
  const price = tidy(inst, priceAt(inst, c.asOfMs));
  const prev = tidy(inst, priceAt(inst, c.prevCloseMs));
  const day = every5m(c.fromMs, c.asOfMs).map((t) => priceAt(inst, t));
  const [yearLow, yearHigh] = yearRange(inst, c.asOfMs);
  const turnover = inst.turnover === null ? null : Math.round(inst.turnover * dayShare(c) * (0.7 + unit(hash(inst.code) + Math.floor(c.fromMs / DAY)) * 0.6));
  return {
    ...head,
    price,
    change: tidy(inst, price - prev),
    change_pct: round2(((price - prev) / prev) * 100),
    day_high: tidy(inst, Math.max(...day, price)),
    day_low: tidy(inst, Math.min(...day, price)),
    volume: turnover === null ? null : Math.round(turnover / price),
    turnover,
    year_high: Math.max(yearHigh, price),
    year_low: Math.min(yearLow, price),
    market_cap: inst.shares === null ? null : Math.round(inst.shares * price),
    as_of: new Date(c.asOfMs).toISOString(),
  };
}

/** Today's (or the last day's) line every 5 minutes, ending at the price shown. Empty for a share with no price. */
export function sparkOf(inst: Instrument, nowMs: number): number[] {
  if (inst.silent) return [];
  const c = venueClock(inst.venue, nowMs);
  return every5m(c.fromMs, c.asOfMs).map((t) => tidy(inst, priceAt(inst, t)));
}

function hourly(inst: Instrument, c: VenueClock): ChartPoint[] {
  const start = Math.floor((c.asOfMs - 7 * DAY) / H) * H;
  const out: ChartPoint[] = [];
  for (let t = start; t < c.asOfMs; t += H) if (isTradingTime(inst.venue, t)) out.push({ t: new Date(t).toISOString(), v: tidy(inst, priceAt(inst, t)) });
  return out;
}

const RANGE_DAYS: Readonly<Record<Exclude<ChartRange, "1g" | "1h">, number>> = { "1a": 30, "3a": 91, "1y": 365, "5y": 1826 };

/** The points of one chart range, oldest first, the last one at the price shown. */
export function chartPoints(inst: Instrument, nowMs: number, range: ChartRange): ChartPoint[] {
  if (inst.silent) return [];
  const c = venueClock(inst.venue, nowMs);
  const last: ChartPoint = { t: new Date(c.asOfMs).toISOString(), v: tidy(inst, priceAt(inst, c.asOfMs)) };
  if (range === "1g") return every5m(c.fromMs, c.asOfMs).map((t) => ({ t: new Date(t).toISOString(), v: tidy(inst, priceAt(inst, t)) }));
  if (range === "1h") return [...hourly(inst, c), last];
  const today = istanbulParts(c.asOfMs).day;
  const from = addDays(today, -RANGE_DAYS[range]);
  const closes = dailyCloses(inst, from, addDays(today, -1), range === "5y" ? 7 : 1);
  return [...closes, last];
}

/** The previous close (crypto: 24 hours ago): the waterline of the "1G" line. */
export function prevCloseOf(inst: Instrument, nowMs: number): number | null {
  if (inst.silent) return null;
  return tidy(inst, priceAt(inst, venueClock(inst.venue, nowMs).prevCloseMs));
}
