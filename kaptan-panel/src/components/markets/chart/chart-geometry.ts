import { smoothArea, smoothPath } from "@/components/ui/curve";
import { calmHatch } from "./chart-hatch";
import { plotX, plotY, yDomain, type Baseline, type ChartPoint, type PlotBox } from "./chart-math";

/** A scale label in the right gutter, at a height in pixels. */
export interface GutterTick {
  y: number;
  value: number;
  /** The waterline's label (ink, semibold, with its name above the price). */
  water: boolean;
}

export interface ChartGeometry {
  xy: ReadonlyArray<{ x: number; y: number }>;
  waterY: number | null;
  line: string;
  hatch: { up: string; down: string };
  /** The wash between the line and the waterline (empty without one). */
  area: string;
  ticks: readonly GutterTick[];
}

/** A scale label closer than this (px) to the waterline's two-line label would print on top of it. */
const TICK_ROOM = 36;

/**
 * Everything the svg draws, in real pixels for the measured box: the ink line, the calm fill between it and the
 * waterline (a faint wash read through sparse strokes of one slant), and the gutter's labels for
 * the highest and lowest price and the waterline. A label that would collide with the waterline's gives way.
 */
export function chartGeometry(allPoints: readonly ChartPoint[], rawBase: Baseline | null, box: PlotBox): ChartGeometry {
  // A missing price (NaN, Infinity) is left out rather than allowed to break the scale or the path.
  const points = allPoints.filter((p) => Number.isFinite(p.v));
  const base = rawBase && Number.isFinite(rawBase.value) ? rawBase : null;
  const values = points.map((p) => p.v);
  const domain = yDomain(values, base?.value ?? null);
  const xy = points.map((p, i) => ({ x: plotX(i, points.length, box), y: plotY(p.v, domain, box) }));
  const waterY = base ? plotY(base.value, domain, box) : null;
  const water: GutterTick[] = base && waterY !== null ? [{ y: waterY, value: base.value, water: true }] : [];
  const ends = values.length > 0 ? [Math.max(...values), Math.min(...values)] : [];
  const scale: GutterTick[] = ends
    .map((v) => ({ y: plotY(v, domain, box), value: v, water: false }))
    .filter((t, i, all) => (i === 0 || t.value !== all[0]!.value) && (waterY === null || Math.abs(t.y - waterY) >= TICK_ROOM));
  const pairs = xy.map((p) => [p.x, p.y] as const);
  return {
    xy,
    waterY,
    line: smoothPath(pairs),
    hatch: waterY === null ? { up: "", down: "" } : calmHatch(xy, waterY),
    area: waterY === null ? "" : smoothArea(pairs, waterY),
    ticks: [...scale, ...water],
  };
}
