import { describe, expect, it } from "vitest";
import type { MarketQuote } from "@/lib/domain/markets";
import { holdOrder, nextTicks, NO_TICKS } from "./ticks";

const q = (code: string, price: number | null) => ({ segment: "bist", code, price }) as MarketQuote;

describe("which prices just moved", () => {
  it("the first answer never animates; later changes count up with their direction", () => {
    let s = nextTicks(NO_TICKS, [q("A", 10), q("B", 5)]);
    expect(s.ticks.size).toBe(0);
    s = nextTicks(s, [q("A", 11), q("B", 5)]);
    expect(s.ticks.get("bist:A")).toEqual({ n: 1, dir: "up" });
    expect(s.ticks.has("bist:B")).toBe(false);
    s = nextTicks(s, [q("A", 10.5), q("B", 4), q("C", 1)]);
    expect(s.ticks.get("bist:A")).toEqual({ n: 2, dir: "down" });
    expect(s.ticks.get("bist:B")).toEqual({ n: 1, dir: "down" });
    // A new row and a row losing its price do not tint.
    expect(s.ticks.has("bist:C")).toBe(false);
    s = nextTicks(s, [q("A", null), q("B", 4)]);
    expect(s.ticks.get("bist:A")?.n).toBe(2);
  });
});

describe("rows never move under the pointer", () => {
  it("keeps the order on screen, drops rows that left, puts new ones last, and says if the order changed", () => {
    const a = q("A", 1);
    const b = q("B", 1);
    const c = q("C", 1);
    expect(holdOrder(["bist:A", "bist:B"], [b, a, c])).toEqual({ items: [a, b, c], changed: true });
    expect(holdOrder(["bist:A", "bist:B", "bist:X"], [a, b])).toEqual({ items: [a, b], changed: false });
    expect(holdOrder([], [a, b]).changed).toBe(false);
  });
});
