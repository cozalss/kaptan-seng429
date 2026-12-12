"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useApi } from "@/lib/api/react";
import { batches } from "./poll";
import { sparkStore } from "./spark-store";

/**
 * Lazy sparklines for a long list: a row registers its element (`observe`, with `data-spark-key`), an
 * IntersectionObserver notes which rows are on screen, and only candidates on screen are asked for, in requests of at
 * most 40 ids. The lines live in one store for the whole tab (`spark-store`), so every list that holds a row draws its
 * line as soon as any list fetched it. A failed request leaves the box empty (the line is decoration) and is asked
 * again after a short pause.
 */
const SETTLE_MS = 150;

export interface Sparklines {
  series: ReadonlyMap<string, readonly number[]>;
  /** Ref callback for a row; the row also carries `data-spark-key`. */
  observe: (el: Element | null) => (() => void) | undefined;
}

const keyOf = (el: Element): string | undefined => (el as HTMLElement).dataset?.sparkKey;

function without(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  if (!set.has(key)) return set;
  const next = new Set(set);
  next.delete(key);
  return next;
}

export function useSparklines(candidates: readonly string[]): Sparklines {
  const api = useApi();
  const series = useSyncExternalStore(sparkStore.subscribe, sparkStore.getSnapshot, sparkStore.getSnapshot);
  const [visible, setVisible] = useState<ReadonlySet<string>>(() => new Set());
  const io = useRef<IntersectionObserver | null>(null);
  /** The rows attached now: a new observer (StrictMode's second mount) observes them all again. */
  const rows = useRef(new Set<Element>());
  const wanted = useMemo(() => new Set(candidates), [candidates]);

  // A row no longer wanted is no longer counted as on screen (state from the previous render, the React way).
  const [seenWanted, setSeenWanted] = useState(wanted);
  if (seenWanted !== wanted) {
    setSeenWanted(wanted);
    const pruned = [...visible].filter((k) => wanted.has(k));
    if (pruned.length !== visible.size) setVisible(new Set(pruned));
  }

  // Rows attach during commit, before effects run: the observer is made on the first row that asks for it.
  const observer = useCallback((): IntersectionObserver | null => {
    if (io.current || typeof IntersectionObserver === "undefined") return io.current;
    io.current = new IntersectionObserver(
      (entries) =>
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const key = keyOf(e.target);
            if (!key) continue;
            if (e.isIntersecting) next.add(key);
            else next.delete(key);
          }
          return next;
        }),
      { rootMargin: "200px 0px" },
    );
    return io.current;
  }, []);

  useEffect(() => {
    // StrictMode mounts twice: the second mount gets a fresh observer for the rows already attached.
    const o = observer();
    const attached = rows.current;
    if (o) for (const el of attached) o.observe(el);
    return () => {
      io.current?.disconnect();
      io.current = null;
    };
  }, [observer]);

  const observe = useCallback(
    (el: Element | null) => {
      if (!el) return undefined;
      rows.current.add(el);
      observer()?.observe(el);
      return () => {
        rows.current.delete(el);
        // The observer of now, not the one this row first met (it may have been replaced).
        io.current?.unobserve(el);
        const key = keyOf(el);
        if (key) setVisible((prev) => without(prev, key));
      };
    },
    [observer],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      const ids = sparkStore.due(visible, wanted, Date.now());
      if (ids.length === 0) return;
      sparkStore.begin(ids);
      for (const chunk of batches(ids)) {
        api
          .marketsSparklines(chunk)
          .then(
            (doc) => sparkStore.done(chunk, doc.series, Date.now()),
            // The line is decoration: leave the box empty and ask again after a short pause.
            () => sparkStore.fail(chunk, Date.now()),
          )
          .finally(() => sparkStore.end(chunk));
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [api, visible, wanted]);

  return { series, observe };
}

/** Test helper: forget every kept line. */
export function __clearSparklines(): void {
  sparkStore.clear();
}
