import type { MarketListSegment, MarketQuote } from "@/lib/domain/markets";
import { MAX_SPARKLINE_IDS, marketKey } from "@/lib/domain/markets";
import { openingsAround } from "./hours";
import { venueOf, type Venue } from "./time";

/**
 * How often a tab asks again (the brief): crypto every 5 s, US and FX every 15 s, BIST and İzlediklerim every 30 s
 * while their market trades (crypto always does); a closed market once every 5 minutes. A hidden tab never asks
 * (startGentlePoll). Sparklines: the top 100 rows of the current order plus the watched ones, only when on screen,
 * at most 40 per request, kept 5 minutes. Pure.
 */
export const CADENCE_MS: Readonly<Record<MarketListSegment, number>> = {
  kripto: 5_000,
  abd: 15_000,
  doviz: 15_000,
  bist: 30_000,
  izlediklerim: 30_000,
};
/** The header strip holds crypto, so it always has something moving. */
export const OVERVIEW_MS = 15_000;
export const CLOSED_MS = 5 * 60_000;

/** After a closed market's known opening it is asked this often for a few minutes (its source may be a bit late). */
export const OPENING_WATCH_MS = 30_000;
const OPENING_WATCH_FOR_MS = 3 * 60_000;
/** The wait ends this long after a known opening, so the first open answer is there within a minute. */
const OPEN_GRACE_MS = 20_000;

/**
 * A closed market's wait: five minutes, cut short so a known opening (`hours.ts`) is picked up within a minute of it,
 * and every 30 s for a few minutes right after one. The soonest of several markets (İzlediklerim) wins.
 */
export function closedWaitMs(venues: Iterable<Venue>, nowMs: number): number {
  let wait = CLOSED_MS;
  for (const venue of new Set(venues)) {
    for (const at of openingsAround(venue, nowMs)) {
      if (at <= nowMs) {
        if (nowMs - at < OPENING_WATCH_FOR_MS) wait = Math.min(wait, OPENING_WATCH_MS);
        continue;
      }
      wait = Math.min(wait, at - nowMs + OPEN_GRACE_MS);
      break;
    }
  }
  return wait;
}

type Polled = Pick<MarketQuote, "segment" | "code" | "market_state">;

/** The list's wait: its market's pace while anything in it trades, else the closed wait (see `closedWaitMs`). */
export function pollEveryMs(segment: MarketListSegment, items: readonly Polled[], nowMs: number): number {
  if (segment === "kripto") return CADENCE_MS.kripto;
  if (items.some((q) => q.market_state !== "closed")) return CADENCE_MS[segment];
  const venues: Venue[] = segment === "izlediklerim" ? items.map(venueOf) : [segment];
  return closedWaitMs(venues, nowMs);
}

export const SPARK_TOP = 100;
export const SPARK_MAX_AGE_MS = 5 * 60_000;

/** The rows that may get a sparkline: the first 100 priced rows of the order shown, and every watched row. */
export function sparkCandidates(sorted: readonly MarketQuote[], top = SPARK_TOP): string[] {
  const out = new Set<string>();
  for (const q of sorted) {
    if (q.price === null) continue;
    if (out.size < top || q.watched) out.add(marketKey(q));
  }
  return [...out];
}

/** Candidates on screen whose line is missing or older than five minutes (and not already on its way). */
export function idsToFetch(
  visible: ReadonlySet<string>,
  candidates: ReadonlySet<string>,
  fetchedAt: Pick<ReadonlyMap<string, number>, "get">,
  nowMs: number,
  maxAgeMs = SPARK_MAX_AGE_MS,
): string[] {
  const out: string[] = [];
  for (const id of visible) {
    if (!candidates.has(id)) continue;
    const at = fetchedAt.get(id);
    if (at === undefined || nowMs - at >= maxAgeMs) out.push(id);
  }
  return out;
}

/** Split into requests of at most `size` ids. */
export function batches<T>(items: readonly T[], size = MAX_SPARKLINE_IDS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
