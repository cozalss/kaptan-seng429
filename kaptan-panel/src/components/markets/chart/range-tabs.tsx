"use client";

import { CHART_RANGES, type ChartRange } from "./chart-math";
import { RANGE_LABEL, RANGE_NAME } from "./chart-words";

/**
 * 1G 1H 1A 3A 1Y 5Y, Midas's own labels (Turkish investors already read them). A pressed button is the range on
 * screen; each name is spoken in full after its label ("1G, 1 gün"), so a voice command by the visible label works.
 */
export function RangeTabs({ value, onChange }: { value: ChartRange; onChange: (r: ChartRange) => void }) {
  return (
    <div role="group" aria-label="Dönem" className="mc-ranges">
      {CHART_RANGES.map((r) => (
        <button key={r} type="button" className="mc-range" aria-pressed={r === value} aria-label={`${RANGE_LABEL[r]}, ${RANGE_NAME[r]}`} title={RANGE_NAME[r]} onClick={() => onChange(r)}>
          {RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}
