import { useId } from "react";
import type { OpinionChangeFilter, OpinionSegment } from "@/lib/domain/opinions";
import type { FeedQuery } from "@/lib/opinions/feed";
import { Icon } from "@/components/ui/icon";

const MARKETS: ReadonlyArray<readonly [OpinionSegment, string]> = [
  ["bist", "Borsa İstanbul"],
  ["abd", "ABD"],
];
const CHANGES: ReadonlyArray<readonly [OpinionChangeFilter, string]> = [
  ["all", "Hepsi"],
  ["up", "Yükseltilenler"],
  ["down", "Düşürülenler"],
];

/**
 * The page's three controls, real buttons and a real field: the market, the change ("Hepsi / Yükseltilenler /
 * Düşürülenler", each with its count once the list is in) and the share filter.
 */
export function Controls({ query, onQuery, counts }: { query: FeedQuery; onQuery: (q: FeedQuery) => void; counts: Record<OpinionChangeFilter, number> | null }) {
  const fieldId = useId();
  return (
    <div className="op-controls">
      <div role="group" aria-label="Piyasa" className="op-seg">
        {MARKETS.map(([m, label]) => (
          <button key={m} type="button" aria-pressed={query.market === m} onClick={() => onQuery({ ...query, market: m })}>
            {label}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Değişime göre" className="op-seg op-seg--change">
        {CHANGES.map(([c, label]) => (
          <button key={c} type="button" aria-pressed={query.change === c} onClick={() => onQuery({ ...query, change: c })}>
            {label}
            {counts ? (
              <span className="op-seg-n">
                <span className="sr-only">: </span>
                {counts[c]}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="op-filter">
        <label htmlFor={fieldId} className="sr-only">
          Hisse süz
        </label>
        <Icon name="search" size={18} className="op-filter-icon" />
        <input
          id={fieldId}
          type="search"
          inputMode="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          placeholder="Hisse kodu ya da adı"
          value={query.text}
          onChange={(e) => onQuery({ ...query, text: e.target.value })}
        />
        {query.text ? (
          <button type="button" className="op-filter-clear" aria-label="Yazıyı sil" onClick={() => onQuery({ ...query, text: "" })}>
            ×
          </button>
        ) : null}
      </div>
    </div>
  );
}
