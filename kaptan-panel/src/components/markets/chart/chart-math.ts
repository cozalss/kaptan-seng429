import type { ChartPoint, ChartRange } from "@/lib/domain/markets";

/**
 * The geometry of the markets price chart: pure numbers, no React, no Turkish. The chart draws the points evenly
 * spaced (a halt or a night is not drawn as empty land) and reads the line against one waterline.
 */

/** One price on the line (its market time and value) and the ranges (1g…5y), as the API sends them. */
export { CHART_RANGES } from "@/lib/domain/markets";
export type { ChartPoint, ChartRange };

/** The drawing box in CSS pixels (the svg's viewBox follows the measured width, so hatching is never stretched). */
export interface PlotBox {
  w: number;
  h: number;
  padX: number;
  padY: number;
}

/** The line is read against this: yesterday's close on 1G (when known), otherwise the range's first price. */
export interface Baseline {
  value: number;
  kind: "prev_close" | "start";
}

export function chartBaseline(range: ChartRange, prevClose: number | null, points: readonly ChartPoint[]): Baseline | null {
  if (range === "1g" && prevClose !== null && prevClose > 0) return { value: prevClose, kind: "prev_close" };
  const first = points[0];
  return first ? { value: first.v, kind: "start" } : null;
}

/** Share of the span left empty above the highest and below the lowest price. */
const AIR = 0.08;
/** A flat line gets a band of this share of its value on each side. */
const FLAT_BAND = 0.01;

/** The scale's low and high: every price and the waterline in view, with a little air around them. */
export function yDomain(values: readonly number[], base: number | null): [number, number] {
  const all = (base === null ? [...values] : [...values, base]).filter(Number.isFinite);
  if (all.length === 0) return [0, 1];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo;
  if (span === 0) {
    const band = Math.abs(lo) * FLAT_BAND || 1;
    return [lo - band, hi + band];
  }
  return [lo - span * AIR, hi + span * AIR];
}

/** x of point i of n, evenly spaced between the side paddings. */
export function plotX(i: number, n: number, box: PlotBox): number {
  if (n <= 1) return box.padX;
  return box.padX + (i / (n - 1)) * (box.w - 2 * box.padX);
}

/** y of a price; the top of the box is the domain's high. */
export function plotY(v: number, [lo, hi]: readonly [number, number], box: PlotBox): number {
  const span = hi - lo || 1;
  return box.padY + (1 - (v - lo) / span) * (box.h - 2 * box.padY);
}

/** The point nearest to a pointer at `fraction` (0..1) of the box's width; null for an empty line. */
export function indexAtFraction(fraction: number, n: number, box: PlotBox): number | null {
  if (n <= 0) return null;
  if (n === 1) return 0;
  const inner = (fraction * box.w - box.padX) / (box.w - 2 * box.padX);
  return Math.max(0, Math.min(n - 1, Math.round(inner * (n - 1))));
}

const PAGE = 10;

/**
 * Where a key moves the picked point: arrows one point, PageUp/PageDown ten, Home/End the ends. With nothing picked
 * yet the latest point is the start. Null for a key the line does not use (or an empty line).
 */
export function stepIndex(key: string, current: number | null, n: number): number | null {
  if (n <= 0) return null;
  const last = n - 1;
  const from = current ?? last;
  const clamp = (i: number) => Math.max(0, Math.min(last, i));
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(from - 1);
    case "ArrowRight":
    case "ArrowUp":
      return clamp(from + 1);
    case "PageDown":
      return clamp(from - PAGE);
    case "PageUp":
      return clamp(from + PAGE);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The move from one price to another, as an amount and a ratio; null when the start is not a usable price. */
export function changeBetween(from: number | null, to: number | null): { abs: number; ratio: number } | null {
  if (from === null || to === null || !Number.isFinite(from) || !Number.isFinite(to) || from <= 0) return null;
  const abs = to - from;
  return { abs, ratio: abs / from };
}

/**
 * Groups markers that would overlap: indices into `xs`, in x order, a new group starting once a marker is at least
 * `minGap` from its group's first marker.
 */
export function clusterByGap(xs: readonly number[], minGap: number): number[][] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x || a.i - b.i);
  const groups: { start: number; members: number[] }[] = [];
  for (const { x, i } of order) {
    const open = groups.at(-1);
    if (open && x - open.start < minGap) groups[groups.length - 1] = { start: open.start, members: [...open.members, i] };
    else groups.push({ start: x, members: [i] });
  }
  return groups.map((g) => g.members);
}
