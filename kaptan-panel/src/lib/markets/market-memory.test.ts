import { describe, expect, it, vi } from "vitest";
import { forgetMarketsUnlessOwner, LruMap, onForgetMarkets } from "./market-memory";

describe("a bounded memory", () => {
  it("keeps at most `max` entries and forgets the least recently used first", () => {
    const m = new LruMap<number>(3);
    m.set("a", 1);
    m.set("b", 2);
    m.set("c", 3);
    expect(m.get("a")).toBe(1); // a is now the newest
    m.set("d", 4);
    expect(m.size).toBe(3);
    expect(m.has("b")).toBe(false);
    expect([...m.keys()]).toEqual(["c", "a", "d"]);
  });

  it("peek reads without making an entry newer", () => {
    const m = new LruMap<number>(2);
    m.set("a", 1);
    m.set("b", 2);
    expect(m.peek("a")).toBe(1);
    m.set("c", 3);
    expect(m.has("a")).toBe(false);
  });
});

describe("whose prices these are", () => {
  it("forgets every market memory when another person signs in, never for the same one", () => {
    const forget = vi.fn();
    const stop = onForgetMarkets(forget);
    forgetMarketsUnlessOwner("u-1");
    forgetMarketsUnlessOwner("u-1");
    expect(forget).not.toHaveBeenCalled();
    forgetMarketsUnlessOwner("u-2");
    expect(forget).toHaveBeenCalledTimes(1);
    stop();
    forgetMarketsUnlessOwner("u-3");
    expect(forget).toHaveBeenCalledTimes(1);
  });
});
