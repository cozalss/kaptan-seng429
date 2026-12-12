import { LruMap, onForgetMarkets } from "./market-memory";
import { idsToFetch, SPARK_MAX_AGE_MS } from "./poll";

/**
 * The sparklines this browser tab has, shared by every list (a subscribe/notify store for `useSyncExternalStore`):
 * a line fetched by one list shows at once in every other list that holds the row. Only a success is stamped; a
 * failure is asked again after a short pause; a line already on its way is never asked for twice. Bounded: it holds
 * more lines than one screen of candidates (100 + 50 watched), so lines on screen are never evicted by each other.
 */
export const SPARK_KEEP = 300;
/** A failed line is asked again after this, not after five minutes. */
export const SPARK_RETRY_MS = 30_000;

interface Line {
  values: readonly number[];
  at: number;
}

const lines = new LruMap<Line>(SPARK_KEEP);
const inFlight = new Set<string>();
const failedAt = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot: ReadonlyMap<string, readonly number[]> = new Map();

function publish(): void {
  snapshot = new Map([...lines.entries()].map(([id, line]) => [id, line.values] as const));
  for (const listener of listeners) listener();
}

const stamps = { get: (id: string) => lines.peek(id)?.at };

export const sparkStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot(): ReadonlyMap<string, readonly number[]> {
    return snapshot;
  },
  /** On screen, wanted, missing or old, not on its way, and not failed a moment ago. */
  due(visible: ReadonlySet<string>, wanted: ReadonlySet<string>, nowMs: number): string[] {
    return idsToFetch(visible, wanted, stamps, nowMs, SPARK_MAX_AGE_MS).filter((id) => {
      if (inFlight.has(id)) return false;
      const failed = failedAt.get(id);
      return failed === undefined || nowMs - failed >= SPARK_RETRY_MS;
    });
  },
  begin(ids: readonly string[]): void {
    for (const id of ids) inFlight.add(id);
  },
  /** The answer for `ids`; an id it left out is kept as an empty line (the server does not know it). */
  done(ids: readonly string[], series: Readonly<Record<string, readonly number[]>>, nowMs: number): void {
    for (const id of ids) {
      lines.set(id, { values: series[id] ?? [], at: nowMs });
      failedAt.delete(id);
    }
    publish();
  },
  fail(ids: readonly string[], nowMs: number): void {
    for (const id of ids) failedAt.set(id, nowMs);
  },
  end(ids: readonly string[]): void {
    for (const id of ids) inFlight.delete(id);
  },
  clear(): void {
    lines.clear();
    inFlight.clear();
    failedAt.clear();
    publish();
  },
};

onForgetMarkets(() => sparkStore.clear());
