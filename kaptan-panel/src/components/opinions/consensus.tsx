import type { CSSProperties } from "react";
import type { Consensus } from "@/lib/domain/opinions";
import { consensusSentence, fmtMoney } from "@/lib/opinions/words";
import { rangeMarks } from "@/lib/opinions/range";

/**
 * One source's count for a share, never mixed with another source's: the sentence carries everything; under it a
 * quiet bar of how the institutions split (olumlu / nötr / olumsuz, in ink weights, not in buy/sell colours) and,
 * when there are targets, a ruler from the lowest to the highest target with the middle one and today's price on it.
 * The drawings repeat the sentence for the eye only.
 */
export function ConsensusLine({ c, price }: { c: Consensus; price: number | null }) {
  const s = consensusSentence(c);
  const total = c.positive + c.neutral + c.negative;
  const marks = rangeMarks(c.target_low, c.target_mid, c.target_high, price);
  return (
    <div className="op-cons">
      <p className="op-cons-counts">{s.counts}</p>
      {total > 0 ? (
        <div className="op-split" aria-hidden>
          {(["positive", "neutral", "negative"] as const).map((k) =>
            c[k] > 0 ? <span key={k} data-k={k} style={{ flexGrow: c[k] } as CSSProperties} /> : null,
          )}
        </div>
      ) : null}
      {s.targets ? (
        <p className="op-cons-targets">
          {s.targets}
          {price !== null ? ` Bugün ${fmtMoney(price, c.currency)}.` : null}
        </p>
      ) : null}
      {marks ? (
        <div className="op-ruler" aria-hidden>
          <span className="op-ruler-span" style={{ left: `${marks.low}%`, width: `${marks.high - marks.low}%` }} />
          {marks.mid !== null ? <span className="op-ruler-mid" style={{ left: `${marks.mid}%` }} /> : null}
          {marks.today !== null ? (
            <span className="op-ruler-today" style={{ left: `${marks.today}%` }}>
              <span className="op-ruler-word" data-edge={marks.today > 80 ? "end" : marks.today < 20 ? "start" : undefined}>
                bugün
              </span>
            </span>
          ) : null}
        </div>
      ) : null}
      <p className="op-cons-src">{s.source}</p>
    </div>
  );
}
