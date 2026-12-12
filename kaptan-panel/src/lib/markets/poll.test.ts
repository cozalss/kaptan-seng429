import { describe, expect, it } from "vitest";
import type { MarketQuote } from "@/lib/domain/markets";
import { batches, CLOSED_MS, closedWaitMs, idsToFetch, pollEveryMs, sparkCandidates } from "./poll";

const q = (code: string, over: Partial<MarketQuote> = {}) => ({ segment: "bist", code, price: 1, watched: false, ...over }) as MarketQuote;
const st = (...phases: MarketQuote["market_state"][]) => phases.map((p) => ({ segment: "bist", code: "X", market_state: p }) as const);
/** A Friday evening, nowhere near an opening. */
const FRI_EVENING = Date.parse("2026-12-11T20:00:00+03:00");

describe("how often a tab asks", () => {
  it("crypto 5 s always; US and FX 15 s and BIST 30 s while open; 5 minutes when closed", () => {
    expect(pollEveryMs("kripto", st("always"), FRI_EVENING)).toBe(5_000);
    expect(pollEveryMs("kripto", [], FRI_EVENING)).toBe(5_000);
    expect(pollEveryMs("abd", st("pre"), FRI_EVENING)).toBe(15_000);
    expect(pollEveryMs("doviz", st("open"), FRI_EVENING)).toBe(15_000);
    expect(pollEveryMs("bist", st("open", "closed"), FRI_EVENING)).toBe(30_000);
    expect(pollEveryMs("izlediklerim", st("closed", "always"), FRI_EVENING)).toBe(30_000);
    expect(pollEveryMs("bist", st("closed"), FRI_EVENING)).toBe(CLOSED_MS);
    expect(pollEveryMs("abd", [], FRI_EVENING)).toBe(CLOSED_MS);
  });
});

describe("a closed market is picked up soon after it opens", () => {
  it("BIST: the wait ends within a minute of Monday's opening session (09:40)", () => {
    const now = Date.parse("2026-12-14T09:37:00+03:00");
    const wait = closedWaitMs(["bist"], now);
    const opens = Date.parse("2026-12-14T09:40:00+03:00");
    expect(now + wait).toBeGreaterThanOrEqual(opens);
    expect(now + wait).toBeLessThanOrEqual(opens + 60_000);
    expect(pollEveryMs("bist", st("closed"), now)).toBe(wait);
  });

  it("just after a known opening it keeps asking every 30 s for a few minutes (the source may be a little late)", () => {
    expect(closedWaitMs(["bist"], Date.parse("2026-12-14T09:41:00+03:00"))).toBe(30_000);
    expect(closedWaitMs(["bist"], Date.parse("2026-12-14T10:30:00+03:00"))).toBe(CLOSED_MS);
  });

  it("not over a weekend: Saturday waits the full five minutes", () => {
    expect(closedWaitMs(["bist"], Date.parse("2026-12-12T09:38:00+03:00"))).toBe(CLOSED_MS);
  });

  it("the US opening (09:30 New York, winter time = 17:30 Istanbul) and FX on Sunday evening New York", () => {
    const us = Date.parse("2026-12-14T17:29:00+03:00");
    expect(us + closedWaitMs(["abd"], us)).toBeLessThanOrEqual(Date.parse("2026-12-14T17:31:00+03:00"));
    const fx = Date.parse("2026-12-14T00:58:00+03:00"); // Sunday 16:58 in New York
    expect(fx + closedWaitMs(["doviz"], fx)).toBeLessThanOrEqual(Date.parse("2026-12-14T01:01:00+03:00"));
  });

  it("İzlediklerim waits for the soonest of its markets", () => {
    const now = Date.parse("2026-12-14T09:38:00+03:00");
    const rows = [{ segment: "abd", code: "AAPL", market_state: "closed" } as const, { segment: "bist", code: "THYAO", market_state: "closed" } as const];
    expect(pollEveryMs("izlediklerim", rows, now)).toBeLessThanOrEqual(3 * 60_000);
  });
});

describe("which sparklines to ask for", () => {
  it("the first 100 priced rows of the order shown, plus every watched row further down", () => {
    const rows = [q("A", { price: null }), ...Array.from({ length: 120 }, (_, i) => q(`R${i}`, { watched: i === 110 }))];
    const ids = sparkCandidates(rows);
    expect(ids).toHaveLength(101);
    expect(ids[0]).toBe("bist:R0");
    expect(ids).toContain("bist:R110");
    expect(ids).not.toContain("bist:A");
    expect(ids).not.toContain("bist:R100");
  });

  it("only candidates on screen, missing or older than five minutes", () => {
    const visible = new Set(["bist:A", "bist:B", "bist:C", "bist:D"]);
    const candidates = new Set(["bist:A", "bist:B", "bist:C"]);
    const fetched = new Map([
      ["bist:A", 1_000_000],
      ["bist:B", 1_000_000 - 301_000],
    ]);
    expect(idsToFetch(visible, candidates, fetched, 1_000_000)).toEqual(["bist:B", "bist:C"]);
  });

  it("at most 40 ids a request", () => {
    const ids = Array.from({ length: 95 }, (_, i) => `bist:R${i}`);
    expect(batches(ids).map((b) => b.length)).toEqual([40, 40, 15]);
    expect(batches([])).toEqual([]);
  });
});
