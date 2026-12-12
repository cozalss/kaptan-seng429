import { beforeEach, describe, expect, it } from "vitest";
import { MarketChart, MarketHeatmap, MarketList, MarketOverview, MarketQuote, MarketSearch, MarketSparklines, MarketWatchList } from "@/lib/domain/markets";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { MockDb } from "./db";
import { createCtx } from "./guard";
import { createMarkets, MARKETS_SEED_KEY, readMarketsSeed, type MarketsSeed } from "./markets";
import { BIST_SHARE_COUNT, BIST_SHARES, COINS, US_SHARES } from "./markets-universe";
import { MARKET_WATCH_KEY } from "./markets-watch";

const SUNDAY = "2027-01-10T11:00:00.000Z";

function setup(seed: MarketsSeed = {}, user = MOCK_USER as typeof MOCK_USER | null) {
  const db = new MockDb(null);
  return { db, api: createMarkets(createCtx(db, user, 0), seed) };
}

describe("the Piyasalar test double", () => {
  beforeEach(() => window.localStorage.clear());

  it("the strip carries the six instruments in order, each answer as the schema says", async () => {
    const { api } = setup();
    const doc = MarketOverview.parse(await api.marketsOverview());
    expect(doc.items.map((q) => `${q.segment}:${q.code}`)).toEqual(["endeks:XU100", "endeks:SPX", "endeks:NDX", "kripto:BTC", "doviz:USDTRY", "doviz:ALTIN"]);
    const [xu100, spx, , btc] = doc.items;
    expect(xu100?.market_state).toBe("open");
    expect(spx?.market_state).toBe("pre");
    expect(btc?.market_state).toBe("always");
    expect(xu100?.kaptan).toBeNull();
  });

  it("BIST lists every share with the indices first; prices, changes and times hang together", async () => {
    const { api } = setup();
    const doc = MarketList.parse(await api.marketsList("bist"));
    expect(doc.items).toHaveLength(BIST_SHARE_COUNT + 2);
    expect(doc.items.slice(0, 2).map((q) => q.code)).toEqual(["XU100", "XU030"]);
    expect(doc.stale).toBe(false);
    const share = doc.items.find((q) => q.code === "KRGCL");
    expect(share?.kaptan).not.toBeNull();
    expect(share?.watched).toBe(true);
    for (const q of doc.items.filter((x) => x.price !== null)) {
      expect(q.price).toBeGreaterThan(0);
      expect(q.day_low ?? 0).toBeLessThanOrEqual(q.price ?? 0);
      expect(q.day_high ?? 0).toBeGreaterThanOrEqual(q.price ?? 0);
      expect(Math.abs(q.change_pct ?? 0)).toBeLessThan(30);
    }
    // Two shares did not trade today: no price, no time.
    expect(doc.items.filter((q) => q.price === null && q.as_of === null)).toHaveLength(2);
    expect(doc.items.some((q) => q.badges.length > 0)).toBe(true);
  });

  it("the codes and names are made up: family prefixes, unique, never a real BIST code", () => {
    const codes = BIST_SHARES.map((i) => i.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every((c) => /^(ORN|DMO|TMS|KRG|MSL|FRZ)[A-Z]{2}$/.test(c))).toBe(true);
    expect(codes).not.toContain("KRGYO");
    expect(US_SHARES).toHaveLength(50);
    expect(COINS.map((c) => c.code)).toContain("BTC");
  });

  it("the other tabs: US with its indices first, crypto in dollars, FX and gold", async () => {
    const { api } = setup();
    const abd = MarketList.parse(await api.marketsList("abd"));
    expect(abd.items.slice(0, 3).map((q) => q.code)).toEqual(["SPX", "NDX", "DJI"]);
    const kripto = MarketList.parse(await api.marketsList("kripto"));
    expect(kripto.items.every((q) => q.currency === "USD" && q.market_state === "always")).toBe(true);
    expect(kripto.items.some((q) => (q.price ?? 1) < 1)).toBe(true);
    const doviz = MarketList.parse(await api.marketsList("doviz"));
    expect(doviz.items.map((q) => q.code)).toEqual(["USDTRY", "EURTRY", "GBPTRY", "ALTIN", "ONS"]);
    const [usd, , , gram, ons] = doviz.items;
    // Gram altın is the ounce times the dollar over 31,1 grams.
    expect(gram?.price).toBeCloseTo(((ons?.price ?? 0) * (usd?.price ?? 0)) / 31.1034768, 0);
  });

  it("İzlediklerim holds the BIST stars and the other markets' stars", async () => {
    const { api } = setup();
    const doc = MarketList.parse(await api.marketsList("izlediklerim"));
    expect(doc.items.map((q) => `${q.segment}:${q.code}`)).toEqual(["bist:ORNEK", "bist:KRGCL", "bist:ORNCM", "kripto:BTC", "doviz:USDTRY", "doviz:ALTIN", "abd:FRZR"]);
    expect(doc.items.every((q) => q.watched)).toBe(true);
  });

  it("stars and un-stars: BIST through the company list, the rest in their own list, audited", async () => {
    const { db, api } = setup({ watch: [] });
    let list = MarketWatchList.parse(await api.marketsWatch("kripto", "FRZK"));
    expect(list.items).toContainEqual({ segment: "kripto", code: "FRZK" });
    expect(window.localStorage.getItem(MARKET_WATCH_KEY)).toContain("FRZK");
    list = await api.marketsWatch("bist", "DMOOT");
    expect(db.snapshot.watchlist).toContain("DMOOT");
    expect(list.items).toContainEqual({ segment: "bist", code: "DMOOT" });
    // Starring twice changes nothing.
    expect((await api.marketsWatch("bist", "DMOOT")).items).toEqual(list.items);
    list = await api.marketsUnwatch("kripto", "FRZK");
    expect(list.items).not.toContainEqual({ segment: "kripto", code: "FRZK" });
    await api.marketsUnwatch("bist", "DMOOT");
    expect(db.snapshot.watchlist).not.toContain("DMOOT");
    expect((await api.marketsUnwatch("bist", "DMOOT")).items).not.toContainEqual({ segment: "bist", code: "DMOOT" });
    const actions = db.snapshot.auditAppends.map((e) => e.action);
    expect(actions).toEqual(["market_watch.added", "watchlist.added", "market_watch.removed", "watchlist.removed"]);
  });

  it("a full list says so (409), an unknown symbol is 404 and a malformed one 422", async () => {
    const { api } = setup({ watch: US_SHARES.map((i) => ({ segment: "abd" as const, code: i.code })) });
    await expect(api.marketsWatch("kripto", "BTC")).rejects.toMatchObject({ status: 409, code: "watchlist_full" });
    await expect(api.marketsQuote("abd", "NOPE")).rejects.toMatchObject({ status: 404, message: "Bu sembolü bulamadım." });
    await expect(api.marketsQuote("abd", "bad code")).rejects.toMatchObject({ status: 422 });
    await expect(api.marketsQuote("nowhere" as "abd", "AAA")).rejects.toMatchObject({ status: 422 });
    const { db, api: full } = setup();
    db.update((s) => ({ ...s, watchlist: BIST_SHARES.slice(0, 50).map((i) => i.code) }));
    await expect(full.marketsWatch("bist", BIST_SHARES[60]?.code ?? "")).rejects.toMatchObject({ status: 409 });
  });

  it("one quote, and its line for every range, ending at the price shown", async () => {
    const { api } = setup();
    const q = MarketQuote.parse(await api.marketsQuote("bist", "KRGCL"));
    for (const range of ["1g", "1h", "1a", "3a", "1y", "5y"] as const) {
      const c = MarketChart.parse(await api.marketsChart("bist", "KRGCL", range));
      expect(c.points.length).toBeGreaterThan(5);
      expect(c.points.at(-1)?.v).toBe(q.price);
      expect(c.prev_close).toBeCloseTo((q.price ?? 0) - (q.change ?? 0), 1);
      const times = c.points.map((p) => Date.parse(p.t));
      expect([...times].sort((a, b) => a - b)).toEqual(times);
    }
    await expect(api.marketsChart("bist", "KRGCL", "9y" as "1y")).rejects.toMatchObject({ status: 422 });
  });

  it("KAP marks on a BIST share's chart; none for the other markets", async () => {
    const { api } = setup();
    const withEvents = await Promise.all(BIST_SHARES.slice(0, 30).map((i) => api.marketsChart("bist", i.code, "1g")));
    const events = withEvents.flatMap((c) => c.events);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => Number.isInteger(e.disclosure_index) && e.title.length > 0)).toBe(true);
    expect((await api.marketsChart("kripto", "BTC", "1g")).events).toEqual([]);
    expect((await api.marketsChart("abd", "FRZR", "1a")).events).toEqual([]);
  });

  it("sparklines for at most 40 ids; an unknown id gets an empty line", async () => {
    const { api } = setup();
    const doc = MarketSparklines.parse(await api.marketsSparklines(["bist:KRGCL", "kripto:BTC", "abd:NOPE", "x:Y"]));
    expect(doc.series["bist:KRGCL"]?.length).toBeGreaterThan(10);
    expect(doc.series["kripto:BTC"]?.length).toBe(289);
    expect(doc.series["abd:NOPE"]).toEqual([]);
    expect(doc.series["x:Y"]).toEqual([]);
    await expect(api.marketsSparklines(Array.from({ length: 41 }, (_, i) => `bist:A${i}`))).rejects.toMatchObject({ status: 422 });
    await expect(api.marketsSparklines([])).rejects.toMatchObject({ status: 422 });
  });

  it("the heat map groups BIST shares by sector, biggest first, 'Diğer' when the sector is unknown", async () => {
    const { api } = setup();
    const doc = MarketHeatmap.parse(await api.marketsHeatmap());
    const totals = doc.sectors.map((s) => s.items.reduce((n, i) => n + i.market_cap, 0));
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    expect(doc.sectors.map((s) => s.name)).toContain("Diğer");
    expect(doc.sectors.flatMap((s) => s.items)).toHaveLength(BIST_SHARE_COUNT - 2);
  });

  it("search finds any market, BIST first, at most 12, Turkish letters folded", async () => {
    const { api } = setup();
    const doc = MarketSearch.parse(await api.marketsSearch("koru"));
    expect(doc.results.length).toBeLessThanOrEqual(12);
    expect(doc.results[0]?.exchange_tr).toBe("Borsa İstanbul");
    expect((await api.marketsSearch("bitcoin")).results[0]).toEqual({ segment: "kripto", code: "BTC", name: "Bitcoin", exchange_tr: "Kripto" });
    expect((await api.marketsSearch("ALTIN")).results.map((r) => r.code)).toContain("ALTIN");
    await expect(api.marketsSearch(" ")).rejects.toMatchObject({ status: 422 });
    await expect(api.marketsSearch("x".repeat(41))).rejects.toMatchObject({ status: 422 });
  });

  it("a seeded Sunday closes everything but crypto; stale and failing are honoured; no session = 401", async () => {
    const sunday = setup({ at: SUNDAY, stale: true });
    const list = await sunday.api.marketsList("bist");
    expect(list.items.every((q) => q.market_state === "closed")).toBe(true);
    expect(list.stale).toBe(true);
    expect((await sunday.api.marketsList("doviz")).items[0]?.market_state).toBe("closed");
    expect((await sunday.api.marketsList("kripto")).items[0]?.market_state).toBe("always");
    const down = setup({ failing: true });
    await expect(down.api.marketsList("bist")).rejects.toMatchObject({ status: 503, message: "Fiyatları şu an getiremedim." });
    await expect(down.api.marketsOverview()).rejects.toMatchObject({ status: 503 });
    await expect(down.api.marketsHeatmap()).rejects.toMatchObject({ status: 503 });
    await expect(setup({}, null).api.marketsList("bist")).rejects.toMatchObject({ status: 401 });
    await expect(setup().api.marketsList("everything" as "bist")).rejects.toMatchObject({ status: 422 });
  });

  it("reads its seed from the browser, and ignores a broken one", () => {
    window.localStorage.setItem(MARKETS_SEED_KEY, JSON.stringify({ stale: true }));
    expect(readMarketsSeed()).toEqual({ stale: true });
    window.localStorage.setItem(MARKETS_SEED_KEY, "{oops");
    expect(readMarketsSeed()).toEqual({});
  });

  it("keeps the other markets' stars across a reload of the same session, not of a new one", async () => {
    const db = new MockDb(null);
    await createMarkets(createCtx(db, MOCK_USER, 0), {}).marketsWatch("kripto", "FRZT");
    const again = new MockDb(null, db.snapshot.startedAtReal);
    db.update((s) => s);
    const items = (await createMarkets(createCtx(again, MOCK_USER, 0), {}).marketsList("izlediklerim")).items.map((q) => q.code);
    expect(items).toContain("FRZT");
    const fresh = new MockDb(null, db.snapshot.startedAtReal + 1);
    const none = (await createMarkets(createCtx(fresh, MOCK_USER, 0), {}).marketsList("izlediklerim")).items.map((q) => q.code);
    expect(none).not.toContain("FRZT");
  });
});
