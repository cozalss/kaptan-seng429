import { OpinionsFeed, StockOpinions, type OpinionSegment } from "@/lib/domain/opinions";
import { MockDb } from "./db";
import { createCtx } from "./guard";
import { createOpinions, OPINIONS_SEED_KEY, readOpinionsSeed, type OpinionsSeed } from "./opinions";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { ApiError } from "../types";

function api(seed: OpinionsSeed = {}, signedIn = true) {
  const db = new MockDb(null);
  const ctx = createCtx(db, signedIn ? MOCK_USER : null, 0);
  return createOpinions(ctx, seed);
}

async function rejects(p: Promise<unknown>, status: number) {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect((e as ApiError).status).toBe(status);
}

describe("mock opinions feed", () => {
  it("answers the contract, newest first, one market at a time, with a fixed-template sentence", async () => {
    const feed = OpinionsFeed.parse(await api().opinionsFeed({ market: "bist" }));
    expect(feed.items.length).toBeGreaterThan(10);
    expect(feed.items.every((o) => o.segment === "bist")).toBe(true);
    const dates = feed.items.map((o) => o.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(feed.updated_at).toMatch(/T16:30:00/);
    expect(feed.items.every((o) => o.summary_tr.length > 0 && !/analist/i.test(o.summary_tr))).toBe(true);
    // Rows over a year old carry the flag.
    expect(feed.items.some((o) => o.old)).toBe(true);
    expect(feed.items.filter((o) => o.old).every((o) => o.date < "2026-01-11")).toBe(true);
  });

  it("filters by change and cuts at the limit", async () => {
    const up = await api().opinionsFeed({ market: "abd", change: "up" });
    expect(up.items.length).toBeGreaterThan(0);
    expect(up.items.every((o) => o.change === "up" && o.currency === "USD")).toBe(true);
    expect((await api().opinionsFeed({ market: "bist", limit: 3 })).items).toHaveLength(3);
  });

  it("refuses a bad market, change or limit, and a signed-out caller", async () => {
    await rejects(api().opinionsFeed({ market: "kripto" as OpinionSegment }), 422);
    await rejects(api().opinionsFeed({ market: "bist", change: "x" as "up" }), 422);
    await rejects(api().opinionsFeed({ market: "bist", limit: 0 }), 422);
    await rejects(api().opinionsFeed({ market: "bist", limit: 201 }), 422);
    await rejects(api({}, false).opinionsFeed({ market: "bist" }), 401);
  });

  it("holds nothing yet, or fails, when the seed says so", async () => {
    expect(await api({ empty: true }).opinionsFeed({ market: "bist" })).toEqual({ updated_at: null, items: [] });
    await rejects(api({ failing: true }).opinionsFeed({ market: "bist" }), 503);
  });
});

describe("mock opinions for one share", () => {
  it("today's price, every source's count, and the share's rows", async () => {
    const s = StockOpinions.parse(await api().opinionsFor("bist", "KRGCL"));
    expect(s.price).not.toBeNull();
    expect(s.consensus.map((c) => c.source)).toEqual(["yahoo", "hedeffiyat"]);
    for (const c of s.consensus) expect(c.positive + c.neutral + c.negative).toBe(c.count);
    expect(s.opinions.length).toBe(3);
    expect(s.opinions.every((o) => o.code === "KRGCL")).toBe(true);
  });

  it("empty lists, never a 404, for a share nobody covers or the double does not know", async () => {
    const none = await api().opinionsFor("bist", "ORNTX");
    expect(none.opinions).toEqual([]);
    expect(none.consensus).toEqual([]);
    const unknown = await api().opinionsFor("abd", "ZZZZ");
    expect(unknown).toEqual({ code: "ZZZZ", name: "ZZZZ", price: null, currency: "USD", consensus: [], opinions: [] });
    expect((await api({ empty: true }).opinionsFor("bist", "KRGCL")).consensus).toEqual([]);
  });

  it("refuses a malformed address", async () => {
    await rejects(api().opinionsFor("bist", "krgcl"), 422);
    await rejects(api().opinionsFor("doviz" as OpinionSegment, "USDTRY"), 422);
    await rejects(api({ failing: true }).opinionsFor("bist", "KRGCL"), 503);
  });
});

describe("readOpinionsSeed", () => {
  afterEach(() => window.localStorage.removeItem(OPINIONS_SEED_KEY));
  it("reads the browser seed and survives a broken one", () => {
    expect(readOpinionsSeed()).toEqual({});
    window.localStorage.setItem(OPINIONS_SEED_KEY, JSON.stringify({ empty: true }));
    expect(readOpinionsSeed()).toEqual({ empty: true });
    window.localStorage.setItem(OPINIONS_SEED_KEY, "{");
    expect(readOpinionsSeed()).toEqual({});
  });
});
