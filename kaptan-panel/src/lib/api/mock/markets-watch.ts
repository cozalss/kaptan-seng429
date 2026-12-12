import type { MarketWatchKey } from "@/lib/domain/markets";
import type { MockDb } from "./db";

/**
 * The double's watch list for everything that is not a BIST share (a US share, a coin, a currency, an index): the
 * backend's `core.market_watch`. BIST shares live in the company watch list (`db.snapshot.watchlist`) so a star on
 * the company page and one here are the same star. Kept beside the session state (localStorage) and started again
 * with it: a reset session (`startedAtReal` changed) starts from the seed.
 */
export const MARKET_WATCH_KEY = "kaptan-mock-market-watch";
export const MAX_MARKET_WATCH = 50;

/** A few non-BIST stars so İzlediklerim opens with every kind of market in it. */
export const SEED_MARKET_WATCH: readonly MarketWatchKey[] = [
  { segment: "kripto", code: "BTC" },
  { segment: "doviz", code: "USDTRY" },
  { segment: "doviz", code: "ALTIN" },
  { segment: "abd", code: "FRZR" },
];

interface Stored {
  session: number;
  items: MarketWatchKey[];
}

const memory = new WeakMap<MockDb, MarketWatchKey[]>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function load(db: MockDb, seed: readonly MarketWatchKey[]): MarketWatchKey[] {
  try {
    const raw = storage()?.getItem(MARKET_WATCH_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
    if (parsed && parsed.session === db.snapshot.startedAtReal && Array.isArray(parsed.items)) return parsed.items;
  } catch {
    // Unreadable: start from the seed.
  }
  return [...seed];
}

export function marketWatchOf(db: MockDb, seed: readonly MarketWatchKey[] = SEED_MARKET_WATCH): readonly MarketWatchKey[] {
  const hit = memory.get(db);
  if (hit) return hit;
  const items = load(db, seed);
  memory.set(db, items);
  return items;
}

export function saveMarketWatch(db: MockDb, items: MarketWatchKey[]): void {
  memory.set(db, items);
  try {
    storage()?.setItem(MARKET_WATCH_KEY, JSON.stringify({ session: db.snapshot.startedAtReal, items } satisfies Stored));
  } catch {
    // Storage full or blocked: the list lives for this tab only.
  }
}
