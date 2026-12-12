import "./markets.css";

import { useId } from "react";
import { sparkGeometry, withLast } from "@/lib/markets/spark";
import { cn } from "@/lib/utils";

const W = 96;
const H = 28;

/**
 * The day's line against yesterday's close (the waterline): what rose above it washed in indigo, what sank below it in
 * claret, the line itself in soft ink, never bright green or red. `last` (the price shown now) is added when the line
 * has not caught up with it. Decoration beside a chip that says the number (aria-hidden); an empty box when there
 * is no line, so the column keeps its width.
 */
export function MarketSpark({ values, waterline, last = null, className }: { values: readonly number[] | undefined; waterline: number | null; last?: number | null; className?: string }) {
  const id = useId();
  const geo = values ? sparkGeometry(withLast(values, last), waterline, W, H) : null;
  if (!geo) return <span aria-hidden className={cn("mk-spark", className)} />;
  const above = `${id}-above`;
  const below = `${id}-below`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className={cn("mk-spark", className)}>
      <defs>
        <clipPath id={above}>
          <rect x="0" y="-4" width={W} height={geo.waterY + 4} />
        </clipPath>
        <clipPath id={below}>
          <rect x="0" y={geo.waterY} width={W} height={H - geo.waterY + 4} />
        </clipPath>
      </defs>
      <path d={geo.area} className="mk-spark__up" clipPath={`url(#${above})`} />
      <path d={geo.area} className="mk-spark__down" clipPath={`url(#${below})`} />
      <line x1="0" x2={W} y1={geo.waterY} y2={geo.waterY} className="mk-spark__water" />
      <path d={geo.line} className="mk-spark__line" />
    </svg>
  );
}
