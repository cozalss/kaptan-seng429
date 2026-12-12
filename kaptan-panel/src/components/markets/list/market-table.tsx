"use client";

import { useMemo, useRef, useState } from "react";
import { marketKey, type MarketQuote } from "@/lib/domain/markets";
import { sparkCandidates } from "@/lib/markets/poll";
import type { SortKey } from "@/lib/markets/sort";
import { rowTimeNote } from "@/lib/markets/time";
import { holdOrder, nextTicks, NO_TICKS } from "@/lib/markets/ticks";
import { useSparklines } from "@/lib/markets/use-sparklines";
import { useNow } from "@/lib/clock";
import { href } from "@/lib/nav";
import { MarketRow } from "@/components/markets/shared";

/** The first screenful lays out at once; the rest skip layout until scrolled to (content-visibility). */
const EAGER_ROWS = 12;

/** Which head carries the order (only the active one gets aria-sort, as the APG pattern asks). */
const SORTED_HEAD: Partial<Record<SortKey, { col: "name" | "chg" | "vol"; dir: "ascending" | "descending" }>> = {
  ad: { col: "name", dir: "ascending" },
  yukselen: { col: "chg", dir: "descending" },
  dusen: { col: "chg", dir: "ascending" },
  islem: { col: "vol", dir: "descending" },
};

export interface MarketTableProps {
  /** Rows already filtered and in the chosen order. */
  items: readonly MarketQuote[];
  sort: SortKey;
  /** The table's name: what it lists, its order and its size. */
  label: string;
  /** The section's newest market time. */
  sectionAsOf: string | null;
  /** Rolling digits (short lists only). */
  flow?: boolean;
  announce: (sentence: string) => void;
  /** A row's star was pressed (before the server answers); may return the undo for a refusal. */
  onStarToggle?: (quote: MarketQuote, want: boolean) => (() => void) | undefined;
  /** The server's answer to a row's star. */
  onStarred?: (quote: MarketQuote, watched: boolean) => void;
}

/** Ticks for the prices that moved since the last answer (state kept the React way: from the previous render). */
function useTicks(items: readonly MarketQuote[]) {
  const [seen, setSeen] = useState(items);
  const [state, setState] = useState(() => nextTicks(NO_TICKS, items));
  if (items !== seen) {
    setSeen(items);
    setState(nextTicks(state, items));
  }
  return state.ticks;
}

/**
 * A market as an ARIA table of grid rows. A poll re-renders only the rows that changed and tints the prices that
 * moved; while the pointer or the focus is inside, the order on screen holds and "Sıra değişti · Yenile" offers the
 * new one. Sparklines come lazily for the rows on screen.
 */
export function MarketTable({ items, sort, label, sectionAsOf, flow = false, announce, onStarToggle, onStarred }: MarketTableProps) {
  const ticks = useTicks(items);
  const now = useNow(30_000);
  const [held, setHeld] = useState<string[] | null>(null);
  const inside = useRef({ pointer: false, focus: false });
  const shown = held ? holdOrder(held, items) : { items: [...items], changed: false };
  const candidates = useMemo(() => sparkCandidates(items), [items]);
  const sparks = useSparklines(candidates);
  const sorted = SORTED_HEAD[sort];
  const ariaSort = (col: "name" | "chg" | "vol") => (sorted?.col === col ? sorted.dir : undefined);

  const enter = (what: "pointer" | "focus") => {
    inside.current[what] = true;
    if (!held) setHeld(shown.items.map(marketKey));
  };
  const leave = (what: "pointer" | "focus") => {
    inside.current[what] = false;
    if (!inside.current.pointer && !inside.current.focus) setHeld(null);
  };

  return (
    <div
      role="table"
      aria-label={label}
      aria-rowcount={shown.items.length + 1}
      className="mk-table"
      onPointerEnter={() => enter("pointer")}
      onPointerLeave={() => leave("pointer")}
      onFocus={() => enter("focus")}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leave("focus");
      }}
    >
      <div role="rowgroup">
        <div role="row" className="mk-head">
          <span role="columnheader" className="mk-c-disc">
            <span className="sr-only">Simge</span>
          </span>
          <span role="columnheader" aria-sort={ariaSort("name")} className="mk-c-name">
            Ad
            {shown.changed ? (
              <>
                {" · "}
                <button type="button" className="mk-reorder" onClick={() => setHeld(items.map(marketKey))}>
                  Sıra değişti · Yenile
                </button>
              </>
            ) : null}
          </span>
          <span role="columnheader" className="mk-c-spark">
            <span className="sr-only">Bugünkü çizgi</span>
          </span>
          <span role="columnheader" data-align="end" className="mk-c-price">
            Fiyat
          </span>
          <span role="columnheader" aria-sort={ariaSort("chg")} data-align="end" className="mk-c-chg">
            Değişim
          </span>
          <span role="columnheader" aria-sort={ariaSort("vol")} data-align="end" className="mk-c-vol">
            İşlem hacmi
          </span>
          <span role="columnheader" className="mk-c-star">
            <span className="sr-only">İzle</span>
          </span>
        </div>
      </div>
      <div role="rowgroup">
        {shown.items.map((q, i) => {
          const key = marketKey(q);
          return (
            <MarketRow
              key={key}
              quote={q}
              href={href.market(q.segment, q.code)}
              timeNote={now === null ? null : rowTimeNote(q.as_of, sectionAsOf, now)}
              spark={sparks.series.get(key)}
              tick={ticks.get(key) ?? null}
              flow={flow}
              eager={i < EAGER_ROWS}
              observe={sparks.observe}
              announce={announce}
              onStarToggle={onStarToggle}
              onStarred={onStarred}
            />
          );
        })}
      </div>
    </div>
  );
}
