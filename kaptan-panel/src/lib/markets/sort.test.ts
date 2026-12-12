import { describe, expect, it } from "vitest";
import type { MarketQuote } from "@/lib/domain/markets";
import { applyChips, defaultSort, filterQuotes, isSortKey, sortOptions, sortQuotes, SORT_LABEL } from "./sort";

function q(code: string, over: Partial<MarketQuote> = {}): MarketQuote {
  return {
    segment: "bist",
    code,
    name: `${code} A.Ş.`,
    currency: "TRY",
    price: 10,
    change: 0,
    change_pct: 0,
    day_high: null,
    day_low: null,
    volume: null,
    turnover: null,
    year_high: null,
    year_low: null,
    market_cap: null,
    as_of: null,
    market_state: "open",
    sector: null,
    badges: [],
    kaptan: null,
    watched: false,
    ...over,
  };
}

const index = q("XU100", { segment: "endeks", name: "BIST 100", turnover: null, change_pct: -2 });
const rows = [
  index,
  q("KRGCL", { name: "KORU ÇELİK A.Ş.", turnover: 5e8, change_pct: 1.2 }),
  q("ORNEK", { name: "MİSAL ENERJİ A.Ş.", turnover: 2e9, change_pct: -3.1 }),
  q("DMOIN", { name: "DOĞU İNŞAAT A.Ş.", turnover: null, change_pct: null, price: null }),
  q("ISIKL", { name: "IŞIK LASTİK A.Ş.", turnover: 9e7, change_pct: 0.4 }),
];
const codes = (xs: readonly MarketQuote[]) => xs.map((x) => x.code);

describe("sorting a market list", () => {
  it("indices stay on top; the rest by money traded, rises, falls or name; missing values last", () => {
    expect(codes(sortQuotes(rows, "islem"))).toEqual(["XU100", "ORNEK", "KRGCL", "ISIKL", "DMOIN"]);
    expect(codes(sortQuotes(rows, "yukselen"))).toEqual(["XU100", "KRGCL", "ISIKL", "ORNEK", "DMOIN"]);
    expect(codes(sortQuotes(rows, "dusen"))).toEqual(["XU100", "ORNEK", "ISIKL", "KRGCL", "DMOIN"]);
    // Turkish alphabet: Doğu < Işık < Koru < Misal.
    expect(codes(sortQuotes(rows, "ad"))).toEqual(["XU100", "DMOIN", "ISIKL", "KRGCL", "ORNEK"]);
    expect(codes(sortQuotes(rows, "eklenis"))).toEqual(codes(rows));
  });

  it("never changes the list it was given", () => {
    const before = codes(rows);
    sortQuotes(rows, "ad");
    expect(codes(rows)).toEqual(before);
  });

  it("each tab has its own default and options; a bad address falls back", () => {
    expect(defaultSort("bist")).toBe("islem");
    expect(defaultSort("doviz")).toBe("ad");
    expect(defaultSort("izlediklerim")).toBe("eklenis");
    expect(sortOptions("bist")).toEqual(["islem", "yukselen", "dusen", "ad"]);
    expect(sortOptions("izlediklerim")).toEqual(["eklenis", "yukselen", "dusen", "ad"]);
    expect(isSortKey("dusen")).toBe(true);
    expect(isSortKey("hepsi")).toBe(false);
    expect(SORT_LABEL.islem).toBe("Hacim");
  });
});

describe("filtering a market list as you type", () => {
  it("matches the code or the start of a word in the name, Turkish letters folded", () => {
    expect(codes(filterQuotes(rows, "krg"))).toEqual(["KRGCL"]);
    expect(codes(filterQuotes(rows, "celik"))).toEqual(["KRGCL"]);
    expect(codes(filterQuotes(rows, "ışık"))).toEqual(["ISIKL"]);
    expect(codes(filterQuotes(rows, "isik"))).toEqual(["ISIKL"]);
    expect(codes(filterQuotes(rows, "bist"))).toEqual(["XU100"]);
    expect(codes(filterQuotes(rows, "nerji"))).toEqual([]);
    expect(filterQuotes(rows, "  ")).toBe(rows);
  });

  it("KAPtan's chips: disclosures today, and what you hold", () => {
    const marked = [
      q("A", { kaptan: { pending_proposal: false, kap_today: 2, held: false } }),
      q("B", { kaptan: { pending_proposal: false, kap_today: 0, held: true } }),
      q("C", { kaptan: null }),
    ];
    expect(codes(applyChips(marked, { kap: true, held: false }))).toEqual(["A"]);
    expect(codes(applyChips(marked, { kap: false, held: true }))).toEqual(["B"]);
    expect(codes(applyChips(marked, { kap: true, held: true }))).toEqual([]);
    expect(applyChips(marked, { kap: false, held: false })).toBe(marked);
  });
});
