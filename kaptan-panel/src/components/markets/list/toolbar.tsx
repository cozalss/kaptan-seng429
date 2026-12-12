"use client";

import "./toolbar.css";

import { useId, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { MarketListSegment } from "@/lib/domain/markets";
import { isSortKey, SORT_LABEL, sortOptions, type SortKey } from "@/lib/markets/sort";
import { Icon } from "@/components/ui/icon";
import { FILTER_HINT, FILTER_HINT_SHORT } from "./list-words";
import type { ListQuery, ListView } from "./query";

/**
 * The bar under the tabs: the market's state on the left (`status`) and, on BIST, the view (list or heat map) on the
 * right. Under it, for a list: the filter, KAPtan's two chips (BIST) and the order, a plain menu ("Sırala"). Every
 * control is a real button, field or menu with its name; pressed states use aria-pressed.
 */
export function Toolbar({
  segment,
  query,
  onQuery,
  text,
  onText,
  filterRef,
  status,
}: {
  segment: MarketListSegment;
  query: ListQuery;
  onQuery: (next: ListQuery) => void;
  text: string;
  onText: (text: string) => void;
  filterRef: RefObject<HTMLInputElement | null>;
  /** The market's state and time (and a stale note); null when there is nothing to say (İzlediklerim). */
  status: ReactNode;
}) {
  const bist = segment === "bist";
  const map = query.view === "harita";
  const chip = (key: keyof ListQuery["chips"]) => () => onQuery({ ...query, chips: { ...query.chips, [key]: !query.chips[key] } });
  return (
    <>
      {status || bist ? (
        <div className="mk-bar">
          <div className="mk-bar__status">{status}</div>
          {bist ? <ViewSwitch view={query.view} onView={(view) => onQuery({ ...query, view })} /> : null}
        </div>
      ) : null}
      {map ? null : (
        <div className="mk-tools">
          <Filter segment={segment} text={text} onText={onText} inputRef={filterRef} />
          {bist ? (
            <div role="group" aria-label="KAPtan’ın süzgeçleri" className="mk-chips">
              <button type="button" aria-pressed={query.chips.kap} onClick={chip("kap")}>
                Bugün KAP’a duyuru verenler
              </button>
              <button type="button" aria-pressed={query.chips.held} onClick={chip("held")}>
                Sende olanlar
              </button>
            </div>
          ) : null}
          <SortMenu segment={segment} sort={query.sort} onSort={(sort) => onQuery({ ...query, sort })} />
        </div>
      )}
    </>
  );
}

function ViewSwitch({ view, onView }: { view: ListView; onView: (v: ListView) => void }) {
  return (
    <div role="group" aria-label="Görünüm" className="mk-seg">
      <button type="button" aria-pressed={view === "liste"} onClick={() => onView("liste")}>
        Liste
      </button>
      <button type="button" aria-pressed={view === "harita"} onClick={() => onView("harita")}>
        Isı haritası
      </button>
    </div>
  );
}

function SortMenu({ segment, sort, onSort }: { segment: MarketListSegment; sort: SortKey; onSort: (s: SortKey) => void }) {
  const id = useId();
  return (
    <div className="mk-sort">
      <label htmlFor={id}>Sırala</label>
      <span className="mk-sort__box">
        <Icon name="sort" size={16} className="mk-sort__icon" />
        <select id={id} value={sort} onChange={(e) => isSortKey(e.target.value) && onSort(e.target.value)}>
          {sortOptions(segment).map((k) => (
            <option key={k} value={k}>
              {SORT_LABEL[k]}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={16} className="mk-sort__chev" />
      </span>
    </div>
  );
}

const WIDE = "(min-width: 768px)";
const subscribeWide = (onChange: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};
const isWide = () => typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches;

/** The example words fit a wide field only; a phone's field says just what to type (the server render is the phone's). */
function useHint(segment: MarketListSegment): string {
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  return wide ? FILTER_HINT[segment] : FILTER_HINT_SHORT;
}

function Filter({ segment, text, onText, inputRef }: { segment: MarketListSegment; text: string; onText: (t: string) => void; inputRef: RefObject<HTMLInputElement | null> }) {
  const id = useId();
  const hint = useHint(segment);
  return (
    <div className="mk-filter">
      <label htmlFor={id} className="sr-only">
        Bu listede ara
      </label>
      <Icon name="search" size={18} className="mk-filter__icon" />
      <input
        id={id}
        ref={inputRef}
        type="search"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // First Escape clears the words, the second leaves the field.
          if (text) {
            e.preventDefault();
            onText("");
          } else e.currentTarget.blur();
        }}
        placeholder={hint}
        aria-keyshortcuts="f"
        autoComplete="off"
        maxLength={40}
        enterKeyHint="search"
      />
      {text ? (
        <button type="button" className="mk-filter__clear" aria-label="Aramayı temizle" onClick={() => onText("")}>
          <span aria-hidden>×</span>
        </button>
      ) : null}
    </div>
  );
}
