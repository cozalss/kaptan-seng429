import { marketKey, type MarketQuote } from "@/lib/domain/markets";

/**
 * Which prices just moved, and which way: each changed price gets a new counter so its cell's tint restarts, and the
 * first answer never animates. Pure: the caller keeps the returned state for the next answer.
 */
export interface Tick {
  n: number;
  dir: "up" | "down";
}

export interface TickState {
  prices: ReadonlyMap<string, number | null>;
  ticks: ReadonlyMap<string, Tick>;
}

export const NO_TICKS: TickState = { prices: new Map(), ticks: new Map() };

export function nextTicks(state: TickState, items: readonly MarketQuote[]): TickState {
  const prices = new Map<string, number | null>();
  const ticks = new Map(state.ticks);
  const first = state.prices.size === 0;
  for (const q of items) {
    const key = marketKey(q);
    prices.set(key, q.price);
    const before = state.prices.get(key);
    if (first || before === undefined || before === null || q.price === null || before === q.price) continue;
    ticks.set(key, { n: (ticks.get(key)?.n ?? 0) + 1, dir: q.price > before ? "up" : "down" });
  }
  return { prices, ticks };
}

/**
 * Rows never move under the pointer or the focus: while the person is inside the list, a new answer keeps the order
 * they are looking at (rows that left drop out, new rows go last) and says whether the order would now differ.
 */
export function holdOrder(held: readonly string[], sorted: readonly MarketQuote[]): { items: MarketQuote[]; changed: boolean } {
  const byKey = new Map(sorted.map((q) => [marketKey(q), q]));
  const kept = held.flatMap((k) => byKey.get(k) ?? []);
  const keptKeys = new Set(kept.map(marketKey));
  const items = [...kept, ...sorted.filter((q) => !keptKeys.has(marketKey(q)))];
  const changed = items.some((q, i) => q !== sorted[i]);
  return { items, changed };
}
