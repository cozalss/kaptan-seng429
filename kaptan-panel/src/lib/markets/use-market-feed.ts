"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startGentlePoll } from "@/components/shell/gentle-poll";
import { useApi } from "@/lib/api/react";
import { errorMessage, isApiError, type KaptanApi } from "@/lib/api/types";
import { LruMap, onForgetMarkets } from "./market-memory";

/**
 * One polled market answer (a tab, the header strip). The first paint shows the last answer this browser tab already
 * had for the key (kept in memory), so coming back to Piyasalar shows prices at once and refreshes them in place.
 * Polls with `startGentlePoll`: one request at a time, nothing while the tab is hidden. A failed poll keeps the old
 * data and records the error, so the screen can say "yenilenmedi" quietly instead of blanking. A new key starts
 * over; an answer that arrives for an old key is kept for later but never shown. The memory is bounded (the
 * least recently used answer goes first) and forgotten when another person signs in (`useMarketsOwner`).
 * Coming back to the tab after a while asks at once even when a closed market's slow poll is not due yet.
 */
export const FEED_KEEP = 50;
/** A tab shown again with an answer older than this asks at once (the poll would wait up to five minutes). */
const SHOW_STALE_MS = 30_000;
const memory = new LruMap<unknown>(FEED_KEEP);
onForgetMarkets(() => memory.clear());

export interface MarketFeed<T> {
  data: T | undefined;
  /** The last failure's sentence, cleared by the next success. */
  error: string | null;
  /** The last failure's machine code ("not_found", "provider_unavailable"…), cleared by the next success. */
  errorCode: string | null;
  /** True only until the first answer (or failure) when nothing was kept. */
  loading: boolean;
  /** Ask now (the "Yeniden dene" link); resolves to true when it worked. */
  refetch: () => Promise<boolean>;
  /** Change the shown (and kept) answer at once, e.g. after a star; the next poll's answer wins. */
  update: (change: (data: T) => T) => void;
}

interface FeedState<T> {
  key: string;
  data: T | undefined;
  error: string | null;
  errorCode: string | null;
  settled: boolean;
}

const fresh = <T,>(key: string): FeedState<T> => ({ key, data: memory.get(key) as T | undefined, error: null, errorCode: null, settled: memory.has(key) });

export function useMarketFeed<T>(key: string, load: (api: KaptanApi) => Promise<T>, everyMs: (data: T | undefined) => number): MarketFeed<T> {
  const api = useApi();
  const [state, setState] = useState<FeedState<T>>(() => fresh<T>(key));
  // A new key (another tab) starts from what is kept for it, during render rather than in an effect.
  const current = state.key === key ? state : fresh<T>(key);
  if (current !== state) setState(current);

  const loadRef = useRef(load);
  const everyRef = useRef(everyMs);
  const dataRef = useRef(current.data);
  const keyRef = useRef(key);
  const answeredAt = useRef<number | null>(null);
  useEffect(() => {
    loadRef.current = load;
    everyRef.current = everyMs;
    dataRef.current = current.data;
    keyRef.current = key;
  });

  const run = useCallback(async (): Promise<boolean> => {
    try {
      const next = await loadRef.current(api);
      memory.set(key, next);
      if (keyRef.current !== key) return true;
      dataRef.current = next;
      answeredAt.current = Date.now();
      setState({ key, data: next, error: null, errorCode: null, settled: true });
      return true;
    } catch (e) {
      const code = isApiError(e) ? e.code : null;
      if (keyRef.current === key) setState((s) => (s.key === key ? { ...s, error: errorMessage(e), errorCode: code, settled: true } : s));
      return false;
    } finally {
      if (keyRef.current === key) answeredAt.current = Date.now();
    }
  }, [api, key]);

  const update = useCallback(
    (change: (data: T) => T) =>
      setState((s) => {
        if (s.key !== key || s.data === undefined) return s;
        const data = change(s.data);
        memory.set(key, data);
        dataRef.current = data;
        return { ...s, data };
      }),
    [key],
  );

  useEffect(
    () =>
      startGentlePoll({
        run: async () => {
          await run();
        },
        everyMs: () => everyRef.current(dataRef.current),
      }),
    [run],
  );

  // Back on the tab: the poll asks at once only after a full wait; a closed market's wait is long.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "hidden" || answeredAt.current === null) return;
      const since = Date.now() - answeredAt.current;
      if (since >= SHOW_STALE_MS && since < everyRef.current(dataRef.current)) {
        answeredAt.current = Date.now();
        void run();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [run]);

  return {
    data: current.data,
    error: current.error,
    errorCode: current.errorCode,
    loading: !current.settled && current.data === undefined,
    refetch: run,
    update,
  };
}

/** Keep an answer for a key (a screen that already has it, so the next view of that key paints at once). */
export function keepMarketAnswer(key: string, value: unknown): void {
  memory.set(key, value);
}

/** What is kept for a key (without making it newer). */
export function readMarketAnswer(key: string): unknown {
  return memory.peek(key);
}

/** Every kept key (to update or drop answers after a change, e.g. a star). */
export function keptMarketKeys(): string[] {
  return [...memory.keys()];
}

/** Forget one kept answer (the next view of that key asks afresh). */
export function dropMarketAnswer(key: string): void {
  memory.delete(key);
}

/** Test helper: forget every kept answer. */
export function __clearMarketMemory(): void {
  memory.clear();
}
