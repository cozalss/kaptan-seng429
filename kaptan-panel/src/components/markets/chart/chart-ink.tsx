"use client";

import { memo, useId } from "react";
import type { ChartGeometry } from "./chart-geometry";

/**
 * The drawing: a faint wash between the price and its waterline (indigo where it stood above, claret where it sank
 * below), read through sparse strokes of one slant, the waterline as a solid rule, and the ink line on top. Real
 * pixels (the viewBox is the measured box), so strokes are never stretched. Decoration for the eye: the slider around
 * it carries the words.
 */
export const ChartInk = memo(function ChartInk({ geo, w, h }: { geo: ChartGeometry; w: number; h: number }) {
  const id = useId();
  // The fill stays between the line's two ends (slanted strokes would lean out past the first point).
  const left = geo.xy[0]?.x ?? 0;
  const span = Math.max(0, (geo.xy.at(-1)?.x ?? w) - left);
  const water = geo.waterY;
  return (
    <svg aria-hidden focusable="false" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mc-ink">
      {water !== null ? (
        <defs>
          <clipPath id={`${id}-up`}>
            <rect x={left} y={0} width={span} height={Math.max(0, water)} />
          </clipPath>
          <clipPath id={`${id}-down`}>
            <rect x={left} y={water} width={span} height={Math.max(0, h - water)} />
          </clipPath>
        </defs>
      ) : null}
      {geo.ticks
        .filter((t) => !t.water)
        .map((t) => (
          <line key={`g-${t.value}`} x1={0} x2={w} y1={t.y} y2={t.y} className="mc-grid" />
        ))}
      {water !== null ? (
        <>
          <g clipPath={`url(#${id}-up)`}>
            <path d={geo.area} className="mc-wash-up" />
            <path d={geo.hatch.up} className="mc-hatch-up" />
          </g>
          <g clipPath={`url(#${id}-down)`}>
            <path d={geo.area} className="mc-wash-down" />
            <path d={geo.hatch.down} className="mc-hatch-down" />
          </g>
          <line x1={0} x2={w} y1={water} y2={water} className="mc-water" />
        </>
      ) : null}
      <path d={geo.line} className="mc-line" />
    </svg>
  );
});
