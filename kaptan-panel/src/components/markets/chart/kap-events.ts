import type { ChartEvent } from "@/lib/domain/markets";
import { changeBetween, type ChartPoint } from "./chart-math";

/**
 * KAP disclosures on a BIST share's price line: what KAPtan called each one, where it sits on the line, and how the
 * price moved since it was published. Pure; the chart and its tests share it.
 */

/** A disclosure as the chart endpoint sends it (`events[]`) and KAPtan's class for it (null: not classed yet). */
export type { ChartEvent };
export type KapEventType = ChartEvent["event_type"];

const EVENT_WORD: Readonly<Record<Exclude<KapEventType, null>, string>> = {
  E1: "Şirket kendi payını aldı",
  E2: "Yönetici/ortak alım yaptı",
  E3: "Önemli iş/ihale",
  E4: "Finansal sonuç",
  FILTER: "Önemsiz bulundu",
  IGNORE: "Önemsiz bulundu",
};

/** KAPtan's class for a disclosure, in plain Turkish. */
export function eventWord(type: KapEventType): string {
  return type === null ? "Henüz sınıflanmadı" : EVENT_WORD[type];
}

/** The four classes KAPtan acts on (the rest were read and set aside). */
export function isSignal(type: KapEventType): boolean {
  return type === "E1" || type === "E2" || type === "E3" || type === "E4";
}

const ms = (iso: string) => Date.parse(iso);

/** The first point at or after `t` (points in time order); null when none is, or the time does not parse. */
export function indexAtOrAfter(points: readonly ChartPoint[], t: string): number | null {
  const target = ms(t);
  if (Number.isNaN(target) || points.length === 0) return null;
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ms(points[mid]!.t) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo < points.length ? lo : null;
}

export interface PlacedEvent {
  event: ChartEvent;
  /** The point the disclosure is drawn on: the first price after it, or the last point when none came yet. */
  index: number;
}

/** Each disclosure on its point, in time order; a disclosure with a broken time is left out. */
export function placeEvents(points: readonly ChartPoint[], events: readonly ChartEvent[]): PlacedEvent[] {
  if (points.length === 0) return [];
  return events
    .filter((e) => !Number.isNaN(ms(e.t)))
    .sort((a, b) => ms(a.t) - ms(b.t))
    .map((event) => ({ event, index: indexAtOrAfter(points, event.t) ?? points.length - 1 }));
}

/**
 * The newest price there is: the quote when its time is at least the line's last point, otherwise the line's end
 * (a quote without a time cannot be placed after the line).
 */
export function latestPrice(points: readonly ChartPoint[], price: number | null, asOf: string | null): ChartPoint | null {
  const last = points.at(-1) ?? null;
  if (price === null || asOf === null || Number.isNaN(ms(asOf))) return last;
  if (last && ms(asOf) < ms(last.t)) return last;
  return { t: asOf, v: price };
}

/**
 * A disclosure published before the line starts is measured from the line's first price only when that is the next
 * trading moment (an overnight or pre-open notice); an older one may have moved the price on days the line does not
 * show, so its reaction is left out rather than guessed.
 */
const MAX_LEAD_MS = 18 * 60 * 60 * 1000;

export interface Reaction {
  /** The first price after publication. */
  from: ChartPoint;
  /** The latest price. */
  to: number;
  abs: number;
  ratio: number;
}

/** "Yayımlandığından beri": from the first price after publication to the latest; null when it cannot be told honestly. */
export function sinceReaction(points: readonly ChartPoint[], eventT: string, latest: ChartPoint | null): Reaction | null {
  const i = indexAtOrAfter(points, eventT);
  if (i === null || latest === null) return null;
  const from = points[i]!;
  if (i === 0 && ms(from.t) - ms(eventT) > MAX_LEAD_MS) return null;
  if (ms(latest.t) <= ms(from.t)) return null;
  const change = changeBetween(from.v, latest.v);
  return change ? { from, to: latest.v, ...change } : null;
}
