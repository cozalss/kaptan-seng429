"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/api/client";
import { errorMessage, type KaptanApi } from "./types";

const ApiContext = createContext<KaptanApi | null>(null);

/**
 * Provides the one API client for the tree: `@/lib/api/client` is the http client in every
 * real build, and only the test flag swaps it for the double (config.ts).
 */
export function ApiProvider({ children, api }: { children: ReactNode; api?: KaptanApi }) {
  const client = useMemo<KaptanApi>(() => api ?? createClient(), [api]);
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): KaptanApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi must be used inside <ApiProvider>");
  return api;
}

/** The client when there is one (a few small pieces may run without it); null outside an <ApiProvider>. */
export function useOptionalApi(): KaptanApi | null {
  return useContext(ApiContext);
}

export interface QueryState<T> {
  data: T | undefined;
  error: string | null;
  /** True only before the first result (use `refreshing` for later reloads). */
  loading: boolean;
  refreshing: boolean;
  refetch: () => Promise<void>;
}

/**
 * Minimal data hook: runs `fn(api)` on mount and whenever `deps` change; keeps the last
 * data while refetching so live updates never flash a skeleton.
 */
export function useApiQuery<T>(fn: (api: KaptanApi) => Promise<T>, deps: ReadonlyArray<unknown> = []): QueryState<T> {
  const api = useApi();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const seq = useRef(0);

  const run = useCallback(async () => {
    const mine = ++seq.current;
    // Yield once so state updates never run synchronously inside the effect that called us.
    await Promise.resolve();
    if (mine !== seq.current) return;
    setRefreshing(true);
    try {
      const result = await fnRef.current(api);
      if (mine !== seq.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(errorMessage(e));
    } finally {
      if (mine === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api]);

  useEffect(() => {
    void run();
    // An answer that lands after the screen has gone (or after the key changed) is dropped, not set on nothing.
    return () => {
      seq.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are the caller's query key
  }, [run, ...deps]);

  return { data, error, loading, refreshing, refetch: run };
}

export interface MutationState<A extends unknown[], R> {
  run: (...args: A) => Promise<R | undefined>;
  pending: boolean;
  error: string | null;
  reset: () => void;
}

/** Wraps a mutation: tracks pending/error and returns undefined on failure (never throws). */
export function useApiMutation<A extends unknown[], R>(fn: (api: KaptanApi, ...args: A) => Promise<R>): MutationState<A, R> {
  const api = useApi();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const run = useCallback(
    async (...args: A) => {
      setPending(true);
      setError(null);
      try {
        return await fnRef.current(api, ...args);
      } catch (e) {
        setError(errorMessage(e));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [api],
  );
  return { run, pending, error, reset: () => setError(null) };
}
