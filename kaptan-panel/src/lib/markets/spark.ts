import { smoothArea, smoothPath } from "@/components/ui/curve";

/**
 * A sparkline drawn against its waterline (yesterday's close; crypto: 24 hours ago): the line, the area between it and
 * the waterline (clipped above and below by the caller) and the waterline's height. The scale always holds the
 * waterline, so a day spent wholly above it still shows where it started. Pure.
 */
export interface SparkGeometry {
  line: string;
  area: string;
  waterY: number;
}

const INSET = 2;

export function sparkGeometry(values: readonly number[], waterline: number | null, width: number, height: number): SparkGeometry | null {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) return null;
  const all = waterline !== null && Number.isFinite(waterline) ? [...clean, waterline] : clean;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  if (hi === lo) return null;
  const y = (v: number) => INSET + (1 - (v - lo) / (hi - lo)) * (height - 2 * INSET);
  const pts = clean.map((v, i) => [(i / (clean.length - 1)) * width, y(v)] as const);
  const waterY = waterline !== null && Number.isFinite(waterline) ? y(waterline) : height - INSET;
  return { line: smoothPath(pts), area: smoothArea(pts, waterY), waterY };
}

/** The day's line with the price shown now as its last point, when the line has not caught up with it yet. */
export function withLast(values: readonly number[], last: number | null): readonly number[] {
  if (last === null || values.length === 0 || values[values.length - 1] === last) return values;
  return [...values, last];
}
