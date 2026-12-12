/**
 * The price chart's fill, calmer than the home page's engraving: a faint wash between the line and its waterline,
 * read through a few evenly spaced strokes of one slant (no cross-hatching, no ragged reach), so a long, jittery
 * range (crypto, a day of minutes) stays quiet. Pure geometry in real pixels.
 */

export interface PlotXY {
  x: number;
  y: number;
}

/** The space between two strokes (px): sparse enough to read as a tint, close enough to read as engraving. */
export const HATCH_GAP = 9;
/** How far a stroke leans back per pixel of height (one slant for both sides). */
const SLANT = 0.16;
/** A stroke shorter than this (px) is a speck: left out. */
const MIN_SPAN = 3;
/** The strokes stop this short of the waterline (px), so the rule stays clean. */
const WATER_GAP = 1.5;

const f1 = (n: number) => n.toFixed(1);

/** The line's height at x, by straight interpolation between its points; null outside it. */
export function lineAt(xy: readonly PlotXY[], x: number): number | null {
  const first = xy[0];
  const last = xy.at(-1);
  if (!first || !last || x < first.x || x > last.x) return null;
  let lo = 0;
  let hi = xy.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xy[mid]!.x <= x) lo = mid;
    else hi = mid;
  }
  const a = xy[lo]!;
  const b = xy[hi]!;
  if (b.x === a.x) return a.y;
  return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
}

/** Evenly spaced strokes from the line toward the waterline: `up` where the line stood above it, `down` below. */
export function calmHatch(xy: readonly PlotXY[], waterY: number): { up: string; down: string } {
  const first = xy[0];
  const last = xy.at(-1);
  if (!first || !last || xy.length < 2) return { up: "", down: "" };
  const up: string[] = [];
  const down: string[] = [];
  // Strokes sit on a fixed grid from the left edge, so a poll that adds a point never shuffles them.
  for (let x = Math.ceil(first.x / HATCH_GAP) * HATCH_GAP; x <= last.x; x += HATCH_GAP) {
    const y = lineAt(xy, x);
    if (y === null) continue;
    const span = waterY - y;
    if (Math.abs(span) < MIN_SPAN + WATER_GAP) continue;
    const end = waterY - Math.sign(span) * WATER_GAP;
    const lean = Math.abs(end - y) * SLANT;
    (span > 0 ? up : down).push(`M${f1(x)} ${f1(y)}L${f1(x - lean)} ${f1(end)}`);
  }
  return { up: up.join(""), down: down.join("") };
}
