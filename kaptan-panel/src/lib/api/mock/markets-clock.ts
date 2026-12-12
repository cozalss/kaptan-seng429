import type { MarketPhase } from "@/lib/domain/markets";
import { addDays, isTradingDay, prevTradingDay } from "@/lib/time";

/**
 * When each market of the test double trades, on the Istanbul clock (UTC+3, no DST). BIST 10:00–18:10 with prices
 * 15 minutes late; US regular hours 17:30–24:00 (winter; the double's day is in January) with 12:00–17:30 before the
 * open and 00:00–04:00 after the close; crypto always; FX on weekdays. Pure.
 */
export type MarketVenue = "bist" | "abd" | "kripto" | "doviz";

const H = 3_600_000;
const MIN = 60_000;
const OFFSET = 3 * H;
const BIST_OPEN = 10 * 60;
const BIST_CLOSE = 18 * 60 + 10;
const BIST_DELAY_MS = 15 * MIN;
const US_PRE = 12 * 60;
const US_OPEN = 17 * 60 + 30;
const US_POST_END = 4 * 60;

/** The Istanbul calendar day, minute of the day and weekday (0 = Sunday) of an instant. */
export function istanbulParts(ms: number): { day: string; min: number; wd: number } {
  const d = new Date(ms + OFFSET);
  return { day: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), wd: d.getUTCDay() };
}

/** The instant of an Istanbul wall-clock minute on a day. */
export function istanbulAt(day: string, min: number): number {
  return Date.parse(`${day}T00:00:00Z`) - OFFSET + min * MIN;
}

const isWeekday = (day: string) => {
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  return wd !== 0 && wd !== 6;
};
const prevWeekday = (day: string) => {
  let d = addDays(day, -1);
  while (!isWeekday(d)) d = addDays(d, -1);
  return d;
};

export interface VenueClock {
  phase: MarketPhase;
  /** The market time of the price shown now. */
  asOfMs: number;
  /** Start and end of the day the price belongs to (the "1G" line runs over it). */
  fromMs: number;
  toMs: number;
  /** When the previous day's close was set (the waterline). */
  prevCloseMs: number;
}

function bist(nowMs: number): VenueClock {
  const { day, min } = istanbulParts(nowMs);
  const trading = isTradingDay(day);
  const session = trading && min >= BIST_OPEN ? day : prevTradingDay(day);
  const fromMs = istanbulAt(session, BIST_OPEN);
  const toMs = istanbulAt(session, BIST_CLOSE);
  const prevCloseMs = istanbulAt(prevTradingDay(session), BIST_CLOSE);
  if (trading && min >= BIST_OPEN && min < BIST_CLOSE) {
    const asOfMs = Math.max(fromMs, Math.floor((nowMs - BIST_DELAY_MS) / MIN) * MIN);
    return { phase: "open", asOfMs, fromMs, toMs, prevCloseMs };
  }
  return { phase: "closed", asOfMs: toMs, fromMs, toMs, prevCloseMs };
}

/** The US day whose regular close (next midnight, Istanbul) is the latest one at or before `nowMs`. */
function lastUsSession(nowMs: number): string {
  let d = istanbulParts(nowMs).day;
  while (!isWeekday(d) || istanbulAt(addDays(d, 1), 0) > nowMs) d = addDays(d, -1);
  return d;
}

function abd(nowMs: number): VenueClock {
  const { day, min } = istanbulParts(nowMs);
  if (isWeekday(day) && min >= US_OPEN) {
    const fromMs = istanbulAt(day, US_OPEN);
    return { phase: "open", asOfMs: Math.floor(nowMs / MIN) * MIN, fromMs, toMs: istanbulAt(addDays(day, 1), 0), prevCloseMs: istanbulAt(prevWeekday(day), 24 * 60) };
  }
  const session = lastUsSession(nowMs);
  const fromMs = istanbulAt(session, US_OPEN);
  const toMs = istanbulAt(addDays(session, 1), 0);
  const prevCloseMs = istanbulAt(prevWeekday(session), 24 * 60);
  const afterClose = isWeekday(addDays(day, -1)) && min < US_POST_END;
  if (afterClose) return { phase: "post", asOfMs: Math.floor(nowMs / MIN) * MIN, fromMs, toMs, prevCloseMs };
  const phase: MarketPhase = isWeekday(day) && min >= US_PRE ? "pre" : "closed";
  return { phase, asOfMs: toMs, fromMs, toMs, prevCloseMs };
}

function kripto(nowMs: number): VenueClock {
  const asOfMs = Math.floor(nowMs / 5_000) * 5_000;
  return { phase: "always", asOfMs, fromMs: asOfMs - 24 * H, toMs: asOfMs, prevCloseMs: asOfMs - 24 * H };
}

function doviz(nowMs: number): VenueClock {
  const { day } = istanbulParts(nowMs);
  const session = isWeekday(day) ? day : prevWeekday(day);
  const fromMs = istanbulAt(session, 0);
  const toMs = istanbulAt(session, 24 * 60 - 1);
  const prevCloseMs = istanbulAt(prevWeekday(session), 24 * 60 - 1);
  if (isWeekday(day)) return { phase: "open", asOfMs: Math.max(fromMs, Math.floor(nowMs / MIN) * MIN - MIN), fromMs, toMs, prevCloseMs };
  return { phase: "closed", asOfMs: toMs, fromMs, toMs, prevCloseMs };
}

const VENUES: Readonly<Record<MarketVenue, (nowMs: number) => VenueClock>> = { bist, abd, kripto, doviz };

export function venueClock(venue: MarketVenue, nowMs: number): VenueClock {
  return VENUES[venue](nowMs);
}

/** Does the venue trade at this instant (the hourly "1H" line keeps only these hours)? */
export function isTradingTime(venue: MarketVenue, ms: number): boolean {
  const { day, min } = istanbulParts(ms);
  if (venue === "kripto") return true;
  if (venue === "doviz") return isWeekday(day);
  if (venue === "bist") return isTradingDay(day) && min >= BIST_OPEN && min <= BIST_CLOSE;
  return isWeekday(day) && min >= US_OPEN;
}

/** The instant a day's close is drawn at on a daily line (the close of the day's trading). */
export function dailyCloseMs(venue: MarketVenue, day: string): number {
  if (venue === "bist") return istanbulAt(day, BIST_CLOSE);
  if (venue === "kripto") return istanbulAt(day, 3 * 60);
  return istanbulAt(day, 24 * 60 - 1);
}

/** Does the venue have a daily close on this day? */
export function hasDailyClose(venue: MarketVenue, day: string): boolean {
  if (venue === "kripto") return true;
  if (venue === "bist") return isTradingDay(day);
  return isWeekday(day);
}
