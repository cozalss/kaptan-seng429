import type { MarketPhase, MarketQuote, MarketSegment } from "@/lib/domain/markets";
import { fmtShortDate, fmtTime } from "@/lib/format";

/**
 * The market time of a price, in words: no "15 dk gecikmeli" banner anywhere, each section says once when its prices
 * traded ("● Açık · 14:05", "Kapalı · Cuma 18:10") and a row only when its own time differs. Istanbul time. Pure.
 */
const MIN = 60_000;
const DAY = 86_400_000;
const OFFSET = 3 * 3_600_000;
/** 00:00–05:59 belongs to the night before ("Cuma gecesi 00:00": the US close, Friday night). */
const NIGHT_ENDS_MIN = 6 * 60;
const ROW_SAME_MS = 5 * MIN;
const LIVE_MS = 60_000;
const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"] as const;

function parts(ms: number): { dayNo: number; min: number } {
  const local = ms + OFFSET;
  return { dayNo: Math.floor(local / DAY), min: Math.floor((local % DAY) / MIN) };
}

/** "14:05" today, "dün 18:10", "dün gece 01:12", "Cuma 18:10", "Cuma gecesi 00:00", "31 Ara 18:10". */
export function marketClock(asOf: string, nowMs: number): string {
  const at = Date.parse(asOf);
  const clock = fmtTime(asOf);
  const a = parts(at);
  const n = parts(nowMs);
  if (a.dayNo >= n.dayNo) {
    // The same calendar day; after midnight only while the night itself is still going on.
    if (a.min >= NIGHT_ENDS_MIN || n.min < NIGHT_ENDS_MIN || a.dayNo > n.dayNo) return clock;
  }
  const night = a.min < NIGHT_ENDS_MIN;
  const shown = night ? a.dayNo - 1 : a.dayNo;
  const ago = n.dayNo - shown;
  if (ago <= 1) return night ? `dün gece ${clock}` : `dün ${clock}`;
  if (ago < 7) {
    const name = WEEKDAYS[new Date(shown * DAY).getUTCDay()] ?? "";
    return night ? `${name} gecesi ${clock}` : `${name} ${clock}`;
  }
  return `${fmtShortDate(asOf)} ${clock}`;
}

/**
 * The same time, as short as a gauge needs: the clock when it traded today ("14:05"), otherwise only the day ("dün",
 * "cuma", "31 Ara"; the night after a day belongs to that day).
 */
export function shortMarketClock(asOf: string, nowMs: number): string {
  const full = marketClock(asOf, nowMs);
  const clock = fmtTime(asOf);
  if (full === clock) return clock;
  const day = full.slice(0, full.length - clock.length).replace(/ (gece|gecesi) $/, " ").trim();
  return WEEKDAYS.some((w) => w === day) ? day.toLocaleLowerCase("tr-TR") : day;
}

export type MarketTone = "open" | "edge" | "closed";

const PHASE_WORD: Readonly<Record<MarketPhase, { tone: MarketTone; word: string }>> = {
  open: { tone: "open", word: "Açık" },
  always: { tone: "open", word: "7/24 açık" },
  pre: { tone: "edge", word: "Açılmadan önce" },
  post: { tone: "edge", word: "Kapandıktan sonra" },
  closed: { tone: "closed", word: "Kapalı" },
};

export interface MarketTimeLabel {
  tone: MarketTone;
  word: string;
  clock: string | null;
  /** The whole line as read: "Açık · 14:05". */
  text: string;
}

export function marketTimeLabel(phase: MarketPhase, asOf: string | null, nowMs: number): MarketTimeLabel {
  const { tone, word } = PHASE_WORD[phase];
  const clock = asOf ? marketClock(asOf, nowMs) : null;
  return { tone, word, clock, text: clock ? `${word} · ${clock}` : word };
}

/** The newest market time in a section (the latest traded price shown); null when nothing has a time. */
export function sectionAsOf(items: ReadonlyArray<Pick<MarketQuote, "as_of">>): string | null {
  let best: string | null = null;
  for (const q of items) if (q.as_of && (best === null || Date.parse(q.as_of) > Date.parse(best))) best = q.as_of;
  return best;
}

const LIVELINESS: readonly MarketPhase[] = ["always", "open", "pre", "post", "closed"];

/** The section's state: the liveliest of its rows (one open row means the market is open). */
export function sectionPhase(items: ReadonlyArray<Pick<MarketQuote, "market_state">>): MarketPhase {
  return LIVELINESS.find((p) => items.some((q) => q.market_state === p)) ?? "closed";
}

/** A row's own time, only when it is more than 5 minutes off its section's ("12:02", "Cuma 18:10"). */
export function rowTimeNote(rowAsOf: string | null, section: string | null, nowMs: number): string | null {
  if (!rowAsOf || !section) return null;
  if (Math.abs(Date.parse(rowAsOf) - Date.parse(section)) <= ROW_SAME_MS) return null;
  return marketClock(rowAsOf, nowMs);
}

export type Venue = "bist" | "abd" | "kripto" | "doviz";

/** Where an instrument trades; an index trades where its shares do (XU… in Istanbul, the rest in the US). */
export function venueOf(q: { segment: MarketSegment; code: string }): Venue {
  if (q.segment === "endeks") return q.code.startsWith("XU") ? "bist" : "abd";
  return q.segment;
}

/** The group heads of İzlediklerim and the names under a price. */
export const VENUE_NAME: Readonly<Record<Venue, string>> = { bist: "Borsa İstanbul", abd: "ABD borsası", kripto: "Kripto", doviz: "Döviz ve altın" };

/** May a small live mark show: crypto, US and FX prices under a minute old while their market trades. Never BIST. */
export function isLive(q: Pick<MarketQuote, "segment" | "code" | "as_of" | "market_state">, nowMs: number): boolean {
  if (venueOf(q) === "bist" || !q.as_of) return false;
  if (q.market_state !== "open" && q.market_state !== "always") return false;
  return nowMs - Date.parse(q.as_of) < LIVE_MS;
}
