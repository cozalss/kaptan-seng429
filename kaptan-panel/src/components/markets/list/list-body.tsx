"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { marketKey, type MarketList, type MarketListSegment, type MarketQuote } from "@/lib/domain/markets";
import { applyChips, filterQuotes, sortQuotes } from "@/lib/markets/sort";
import { isLive, sectionAsOf, sectionPhase, venueOf, VENUE_NAME, type Venue } from "@/lib/markets/time";
import type { MarketFeed } from "@/lib/markets/use-market-feed";
import { rememberWatched, withWatched } from "@/lib/markets/watch-cache";
import { useNow } from "@/lib/clock";
import { href } from "@/lib/nav";
import { MarketTime } from "@/components/markets/shared";
import { HeatmapView } from "@/components/markets/heatmap/heatmap-view";
import { countSentence, SEGMENT_TABS, tableLabel } from "./list-words";
import { useListKeys } from "./list-keys";
import { EmptyWatch, ListError, ListSkeleton, NoMatch, StaleNote, type NoMatchKind } from "./list-states";
import { MarketTable } from "./market-table";
import { listQueryString, parseListQuery, type ListQuery } from "./query";
import { Toolbar } from "./toolbar";

const VENUE_ORDER: readonly Venue[] = ["bist", "abd", "kripto", "doviz"];
const URL_SETTLE_MS = 300;

/**
 * One tab's body: the bar (the market's state, the controls), then the list, the heat map, or İzlediklerim's groups.
 * The view (order, filter, map, chips) is kept in React and mirrored to the address without a round trip
 * (history.replaceState), so a reload or a shared link opens the same view.
 */
export function ListBody({ segment, feed }: { segment: MarketListSegment; feed: MarketFeed<MarketList> }) {
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState<ListQuery>(() => parseListQuery(params, segment));
  const text = useDeferredValue(query.text);
  const filterRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const announce = useCallback((sentence: string) => setSaid(sentence), []);
  useListKeys(rootRef, filterRef, (i) => {
    const tab = SEGMENT_TABS[i];
    if (tab && tab.segment !== segment) router.push(href.markets(tab.segment), { scroll: false });
  });

  useEffect(() => {
    const t = setTimeout(() => {
      const { pathname, search, hash } = window.location;
      const next = `${pathname}${listQueryString(query, segment)}`;
      if (next !== `${pathname}${search}`) window.history.replaceState(window.history.state, "", `${next}${hash}`);
    }, URL_SETTLE_MS);
    return () => clearTimeout(t);
  }, [query, segment]);

  const stars = useStars(segment, feed);
  const items = feed.data?.items;
  const rows = useMemo(
    () => (items ? sortQuotes(applyChips(filterQuotes(stars.hide(items), text), query.chips), query.sort) : []),
    [items, stars, text, query.chips, query.sort],
  );

  if (feed.loading) return <ListSkeleton />;
  if (!feed.data) return <ListError message={feed.error ?? "Yanıt gelmedi."} onRetry={() => void feed.refetch()} />;
  if (segment === "izlediklerim" && feed.data.items.length === 0) return <EmptyWatch />;

  const all = feed.data.items;
  const phase = sectionPhase(all);
  const stale = feed.data.stale || feed.error !== null;
  const map = query.view === "harita";
  const filtered = text.trim() !== "" || query.chips.kap || query.chips.held;
  const noMatch: NoMatchKind | null = rows.length > 0 || !filtered ? null : text.trim() ? "text" : query.chips.kap ? "kap" : "held";
  // İzlediklerim's groups carry their own times: its bar holds only a stale note, when there is one.
  const status =
    segment === "izlediklerim" && !stale ? null : (
      <>
        {segment === "izlediklerim" ? null : <LiveTime items={all} phase={phase} />}
        {stale ? <StaleNote asOf={sectionAsOf(all)} failed={feed.error !== null} onRetry={feed.refetch} /> : null}
      </>
    );

  return (
    <div ref={rootRef} className="mk-section" data-tone={segment === "izlediklerim" ? undefined : phase === "closed" ? "closed" : "open"}>
      <Toolbar segment={segment} query={query} onQuery={setQuery} text={query.text} onText={(t) => setQuery((q) => ({ ...q, text: t }))} filterRef={filterRef} status={status} />
      {map ? (
        <HeatmapView phase={phase} />
      ) : (
        <>
          <p role="status" className="mk-count">
            {countSentence(segment, rows, query.sort, filtered)}
          </p>
          {noMatch ? (
            <NoMatch kind={noMatch} text={text} onClear={() => setQuery((q) => ({ ...q, text: noMatch === "text" ? "" : q.text, chips: noMatch === "text" ? q.chips : { kap: false, held: false } }))} />
          ) : segment === "izlediklerim" ? (
            <WatchGroups rows={rows} query={query} announce={announce} stars={stars} />
          ) : (
            <MarketTable
              items={rows}
              sort={query.sort}
              label={tableLabel(segment, query.sort, rows.length)}
              sectionAsOf={sectionAsOf(all)}
              announce={announce}
              onStarToggle={stars.onToggle}
              onStarred={stars.onStarred}
            />
          )}
        </>
      )}
      <p className="mk-foot">Her fiyat, işlem gördüğü saatle birlikte gösterilir: bölümün saatinden farklıysa satırın kendi saati yazar.</p>
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}

/** The section's state and time, with the still "live" ring for crypto, US and FX prices under a minute old. */
function LiveTime({ items, phase, prefix }: { items: readonly MarketQuote[]; phase: MarketQuote["market_state"]; prefix?: string }) {
  const now = useNow(15_000);
  const live = now !== null && items.some((q) => isLive(q, now));
  return <MarketTime phase={phase} asOf={sectionAsOf(items)} live={live} prefix={prefix} />;
}

/** İzlediklerim, one group per market (each with its own time), digits rolling: it holds at most 50 rows. */
function WatchGroups({ rows, query, announce, stars }: { rows: readonly MarketQuote[]; query: ListQuery; announce: (s: string) => void; stars: Stars }) {
  const groups = useMemo(() => VENUE_ORDER.map((v) => ({ venue: v, items: rows.filter((q) => venueOf(q) === v) })).filter((g) => g.items.length > 0), [rows]);
  return (
    <>
      {groups.map((g) => (
        <section key={g.venue} aria-labelledby={`izle-${g.venue}`} className="mk-group" data-tone={sectionPhase(g.items) === "closed" ? "closed" : "open"}>
          <div className="mk-group__head">
            <h2 id={`izle-${g.venue}`}>{VENUE_NAME[g.venue]}</h2>
            <LiveTime items={g.items} phase={sectionPhase(g.items)} />
          </div>
          <MarketTable items={g.items} sort={query.sort} label={tableLabel("izlediklerim", query.sort, g.items.length, VENUE_NAME[g.venue])} sectionAsOf={sectionAsOf(g.items)} flow announce={announce} onStarToggle={stars.onToggle} onStarred={stars.onStarred} />
        </section>
      ))}
    </>
  );
}

interface Stars {
  /** The rows minus those İzlediklerim already let go of (un-starred, the server's answer still on its way). */
  hide: (items: readonly MarketQuote[]) => readonly MarketQuote[];
  onToggle: (q: MarketQuote, want: boolean) => (() => void) | undefined;
  onStarred: (q: MarketQuote, watched: boolean) => void;
}

/**
 * A row's star: in İzlediklerim an un-starred row leaves at once (and comes back if the server refuses); once the
 * server answers, the shown list and every kept answer carry the new star, and the list is asked again.
 */
function useStars(segment: MarketListSegment, feed: MarketFeed<MarketList>): Stars {
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const { update, refetch } = feed;
  const forget = useCallback(
    (key: string) =>
      setGone((s) => {
        if (!s.has(key)) return s;
        const next = new Set(s);
        next.delete(key);
        return next;
      }),
    [],
  );
  const onToggle = useCallback(
    (q: MarketQuote, want: boolean) => {
      if (segment !== "izlediklerim" || want) return undefined;
      const key = marketKey(q);
      setGone((s) => new Set(s).add(key));
      return () => forget(key);
    },
    [segment, forget],
  );
  const onStarred = useCallback(
    (q: MarketQuote, watched: boolean) => {
      rememberWatched(q.segment, q.code, watched);
      update((d) => withWatched(d, q.segment, q.code, watched));
      forget(marketKey(q));
      void refetch();
    },
    [update, refetch, forget],
  );
  const hide = useCallback((items: readonly MarketQuote[]) => (gone.size === 0 ? items : items.filter((q) => !gone.has(marketKey(q)))), [gone]);
  return useMemo(() => ({ hide, onToggle, onStarred }), [hide, onToggle, onStarred]);
}
