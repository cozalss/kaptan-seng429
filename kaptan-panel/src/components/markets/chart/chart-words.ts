import { crossesYear, fmtChartDay, fmtDate, fmtShortDate, fmtTime } from "@/lib/format";
import { fmtChangePct } from "@/lib/markets/format";
import { changeBetween, type Baseline, type ChartRange } from "./chart-math";
import type { Reaction } from "./kap-events";

/**
 * The chart's words: range names, the waterline's name, the change line under the price, times on the axis and
 * what the scrub and a screen reader say. `alwaysOpen` is crypto (its "day" is the last 24 hours).
 */

export type PriceFormat = (v: number) => string;

export const RANGE_LABEL: Readonly<Record<ChartRange, string>> = { "1g": "1G", "1h": "1H", "1a": "1A", "3a": "3A", "1y": "1Y", "5y": "5Y" };
export const RANGE_NAME: Readonly<Record<ChartRange, string>> = { "1g": "1 gün", "1h": "1 hafta", "1a": "1 ay", "3a": "3 ay", "1y": "1 yıl", "5y": "5 yıl" };

const RANGE_WORD: Readonly<Record<ChartRange, string>> = {
  "1g": "bugün",
  "1h": "son 1 haftada",
  "1a": "son 1 ayda",
  "3a": "son 3 ayda",
  "1y": "son 1 yılda",
  "5y": "son 5 yılda",
};

const RANGE_OF: Readonly<Record<ChartRange, string>> = {
  "1g": "Bugünün",
  "1h": "Son 1 haftanın",
  "1a": "Son 1 ayın",
  "3a": "Son 3 ayın",
  "1y": "Son 1 yılın",
  "5y": "Son 5 yılın",
};

/** When the change happened: "bugün", "son 1 haftada"; crypto's day is "son 24 saatte". */
export function rangeWord(range: ChartRange, alwaysOpen: boolean): string {
  return range === "1g" && alwaysOpen ? "son 24 saatte" : RANGE_WORD[range];
}

/** A ratio as Piyasalar writes a change everywhere: "+%1,05", "−%0,85", "%0,00". */
const pct = (ratio: number) => fmtChangePct(ratio * 100);

const cap = (s: string) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);

/** The waterline's name in the scale gutter. */
export function baselineName(kind: Baseline["kind"], alwaysOpen: boolean): string {
  if (kind === "start") return "Başta";
  return alwaysOpen ? "24 saat önce" : "Dünkü kapanış";
}

function versus(kind: Baseline["kind"], alwaysOpen: boolean): string {
  if (kind === "start") return "başa göre";
  return alwaysOpen ? "24 saat öncesine göre" : "dünkü kapanışa göre";
}

/** "+3,25 ₺" / "−0,42 $" / "0,00 ₺": the sign is written, never only coloured. */
export function signedAmount(n: number, fmt: PriceFormat): string {
  const body = fmt(Math.abs(n));
  if (fmt(0) === body) return body;
  return `${n > 0 ? "+" : "−"}${body}`;
}

/** The period's change in two parts: the words ("Son 1 haftada") and the signed figures, with the ratio for the tone. */
export function periodParts(
  range: ChartRange,
  base: Baseline | null,
  latest: number | null,
  fmt: PriceFormat,
  alwaysOpen: boolean,
): { lead: string; figures: string; ratio: number } | null {
  const change = changeBetween(base?.value ?? null, latest);
  if (!base || !change) return null;
  const figures = `${pct(change.ratio)} (${signedAmount(change.abs, fmt)})`;
  let lead = cap(rangeWord(range, alwaysOpen));
  if (range === "1g" && !alwaysOpen) lead = base.kind === "prev_close" ? "Bugün, dünkü kapanışa göre" : "Bugün, günün ilk fiyatına göre";
  return { lead, figures, ratio: change.ratio };
}

/** The period's change under the chart's head: "Son 1 haftada +%2,10 (+6,30 ₺)". Null without a waterline or price. */
export function periodLine(range: ChartRange, base: Baseline | null, latest: number | null, fmt: PriceFormat, alwaysOpen: boolean): string | null {
  const parts = periodParts(range, base, latest, fmt, alwaysOpen);
  return parts ? `${parts.lead} ${parts.figures}` : null;
}

/** A point's time as the scrub prints it: the clock on 1G, day and clock on 1H, the day (and year) further out. */
export function pointTime(range: ChartRange, t: string, wide: boolean): string {
  if (range === "1g") return wide ? `${fmtShortDate(t)} ${fmtTime(t)}` : fmtTime(t);
  if (range === "1h") return `${fmtShortDate(t)} ${fmtTime(t)}`;
  return fmtChartDay(t, wide);
}

const sameDay = (a: string, b: string) => fmtDate(a) === fmtDate(b);

/** Whether a range's times need the next wider unit (1G over midnight; a long range over new year). */
export function needsWideTimes(range: ChartRange, first: string, last: string): boolean {
  return range === "1g" ? !sameDay(first, last) : crossesYear(fmtIsoDay(first), fmtIsoDay(last));
}

/** The Istanbul calendar day of a moment as YYYY-MM-DD (the year is what `crossesYear` compares). */
function fmtIsoDay(iso: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
}

/** The two labels under the plot. */
export function axisEndLabels(range: ChartRange, first: string, last: string): [string, string] {
  const wide = needsWideTimes(range, first, last);
  return [pointTime(range, first, wide), pointTime(range, last, wide)];
}

/** A disclosure's full date and time: "11 Aralık 2026 09:12". */
export function eventTime(t: string): string {
  return `${fmtDate(t)} ${fmtTime(t)}`;
}

/** The scrub readout and the slider's value text: "14:05 · 312,75 ₺ · dünkü kapanışa göre +%1,05". */
export function scrubLine(time: string, v: number, base: Baseline | null, fmt: PriceFormat, alwaysOpen: boolean): string {
  const head = `${time} · ${fmt(v)}`;
  const change = changeBetween(base?.value ?? null, v);
  if (!base || !change) return head;
  return `${head} · ${versus(base.kind, alwaysOpen)} ${pct(change.ratio)}`;
}

/** The svg's one-sentence summary for a screen reader. */
export function chartSummary(range: ChartRange, values: readonly number[], fmt: PriceFormat, alwaysOpen: boolean): string {
  const of = range === "1g" && alwaysOpen ? "Son 24 saatin" : RANGE_OF[range];
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? first;
  return `${of} fiyat çizgisi: ${fmt(first)} ile başladı, en düşük ${fmt(Math.min(...values))}, en yüksek ${fmt(Math.max(...values))}; son fiyat ${fmt(last)}.`;
}

/** The reaction since a disclosure: a head figure and the two prices it rests on. */
export function reactionLine(r: Reaction, range: ChartRange, wide: boolean, fmt: PriceFormat): { head: string; sub: string } {
  return {
    head: `Yayımlandığından beri ${pct(r.ratio)}`,
    sub: `İlk fiyat ${pointTime(range, r.from.t, wide)} · ${fmt(r.from.v)}, şimdi ${fmt(r.to)}`,
  };
}
