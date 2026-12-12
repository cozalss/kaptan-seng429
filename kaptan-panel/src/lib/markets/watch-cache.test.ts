import { describe, expect, it } from "vitest";
import type { MarketList, MarketQuote } from "@/lib/domain/markets";
import { __clearMarketMemory, keepMarketAnswer, readMarketAnswer } from "./use-market-feed";
import { rememberWatched, withWatched } from "./watch-cache";

const q = (segment: MarketQuote["segment"], code: string, watched = false) => ({ segment, code, watched }) as MarketQuote;
const list = (segment: MarketList["segment"], items: MarketQuote[]): MarketList => ({ segment, items, updated_at: "2027-01-11T10:00:00+03:00", stale: false });

beforeEach(() => __clearMarketMemory());

describe("a star in the kept answers", () => {
  it("flips the row's watched flag without touching the others (a new list)", () => {
    const before = list("abd", [q("abd", "AAPL"), q("abd", "MSFT")]);
    const after = withWatched(before, "abd", "AAPL", true);
    expect(after).not.toBe(before);
    expect(after.items.map((x) => x.watched)).toEqual([true, false]);
    expect(before.items[0]?.watched).toBe(false);
  });

  it("İzlediklerim drops an un-starred row", () => {
    const after = withWatched(list("izlediklerim", [q("abd", "AAPL", true), q("bist", "THYAO", true)]), "abd", "AAPL", false);
    expect(after.items.map((x) => x.code)).toEqual(["THYAO"]);
  });

  it("updates every kept list and quote; a kept İzlediklerim that lacks a new star is forgotten", () => {
    keepMarketAnswer("list:abd", list("abd", [q("abd", "AAPL")]));
    keepMarketAnswer("detail:abd:AAPL", q("abd", "AAPL"));
    keepMarketAnswer("list:izlediklerim", list("izlediklerim", [q("bist", "THYAO", true)]));
    keepMarketAnswer("chart:abd:AAPL:1g", { points: [] });
    rememberWatched("abd", "AAPL", true);
    expect((readMarketAnswer("list:abd") as MarketList).items[0]?.watched).toBe(true);
    expect((readMarketAnswer("detail:abd:AAPL") as MarketQuote).watched).toBe(true);
    expect(readMarketAnswer("list:izlediklerim")).toBeUndefined();
    expect(readMarketAnswer("chart:abd:AAPL:1g")).toEqual({ points: [] });
  });
});
