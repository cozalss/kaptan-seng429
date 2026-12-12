"use client";

import { useEffect, useState } from "react";
import type { SearchResult } from "@/lib/company/company";
import { MARKET_SEARCH_MAX_Q, type MarketSearch } from "@/lib/domain/markets";
import { useApi } from "@/lib/api/react";
import { errorMessage } from "@/lib/api/types";
import { MIN_QUERY, pageRows, rowsOf, TYPING_PAUSE_MS, type SearchRow } from "./search-logic";

export interface SearchState {
  /** Two letters or more were typed. */
  typed: boolean;
  rows: SearchRow[];
  pending: boolean;
  /** The main search (companies, disclosures) failed: its sentence. */
  error: string | null;
  /** Only Piyasalar's search failed: the rest is shown, and the status says prices could not be searched. */
  marketsFailed: boolean;
}

/**
 * The words typed, asked after a short pause: companies and disclosures (GET /search) and prices (GET
 * /markets/search) side by side. Shared by the "/" box and the Ctrl+K palette.
 */
export function useSearch(q: string): SearchState {
  const api = useApi();
  const [result, setResult] = useState<SearchResult | null>(null);
  const [markets, setMarkets] = useState<MarketSearch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marketsFailed, setMarketsFailed] = useState(false);
  /** The words whose answers are on their way: words changed (or too short now) → nothing is pending for them. */
  const [pendingFor, setPendingFor] = useState<string | null>(null);

  useEffect(() => {
    const query = q.trim();
    if (query.length < MIN_QUERY) return;
    let alive = true;
    const timer = setTimeout(() => {
      setPendingFor(query);
      const main = api.search(query).then(
        (r) => alive && (setResult(r), setError(null)),
        (e: unknown) => alive && setError(errorMessage(e)),
      );
      const prices = api.marketsSearch(query.slice(0, MARKET_SEARCH_MAX_Q)).then(
        (r) => alive && (setMarkets(r), setMarketsFailed(false)),
        () => alive && setMarketsFailed(true),
      );
      void Promise.allSettled([main, prices]).then(() => alive && setPendingFor(null));
    }, TYPING_PAUSE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, api]);

  const typed = q.trim().length >= MIN_QUERY;
  const pending = typed && pendingFor === q.trim();
  return { typed, rows: typed ? [...pageRows(q), ...rowsOf(result, markets)] : [], pending, error, marketsFailed };
}

/** The status line under the box: what is happening, or how many results. */
export function searchStatus(s: SearchState): string | null {
  if (!s.typed) return null;
  if (s.pending) return "Arıyorum…";
  if (s.error) return s.error;
  const missing = s.marketsFailed ? " Fiyatlarda şu an arayamadım." : "";
  return s.rows.length === 0 ? `Bu aramaya uyan bir şey bulamadım.${missing}` : `${s.rows.length} sonuç${missing ? ` ·${missing}` : ""}`;
}
