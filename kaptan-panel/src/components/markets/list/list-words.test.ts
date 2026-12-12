import { describe, expect, it } from "vitest";
import type { MarketQuote } from "@/lib/domain/markets";
import { countSentence, pageSentence, tableLabel, watchLead } from "./list-words";

const ist = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), (h ?? 0) - 3, m ?? 0)).toISOString();
};
const NOW = Date.parse(ist("2027-01-11", "13:40"));
const xu = (over: Partial<MarketQuote>) => ({ segment: "endeks", code: "XU100", price: 10842, change_pct: 0.84, as_of: ist("2027-01-11", "13:25"), market_state: "open", ...over }) as MarketQuote;
const q = (segment: MarketQuote["segment"], pct: number | null) => ({ segment, code: "X", change_pct: pct }) as MarketQuote;

describe("the page's sentence", () => {
  it("open, closed today, closed yesterday and closed last week", () => {
    expect(pageSentence(xu({}), NOW)).toBe("Borsa açık; BIST\u00a0100 bugün %0,84 yukarıda.");
    expect(pageSentence(xu({ change_pct: -1.24 }), NOW)).toBe("Borsa açık; BIST\u00a0100 bugün %1,2 aşağıda.");
    expect(pageSentence(xu({ change_pct: 0.001 }), NOW)).toBe("Borsa açık; BIST\u00a0100 bugün dünle aynı yerde.");
    expect(pageSentence(xu({ market_state: "closed", as_of: ist("2027-01-11", "18:10") }), Date.parse(ist("2027-01-11", "19:00")))).toBe("Borsa kapandı; BIST\u00a0100 bugünü %0,84 yukarıda bitirdi.");
    expect(pageSentence(xu({ market_state: "closed", as_of: ist("2027-01-10", "18:10") }), NOW)).toBe("Borsa kapalı; BIST\u00a0100 dünü %0,84 yukarıda bitirdi.");
    expect(pageSentence(xu({ market_state: "closed", change_pct: 0, as_of: ist("2027-01-08", "18:10") }), Date.parse(ist("2027-01-10", "12:00")))).toBe("Borsa kapalı; BIST\u00a0100 cuma gününü değişmeden bitirdi.");
  });

  it("says something true without the index", () => {
    expect(pageSentence(undefined, NOW)).toBe("BIST, ABD, kripto, döviz ve altın: hepsi bir arada.");
    expect(pageSentence(xu({ price: null }), NOW)).toBe("BIST, ABD, kripto, döviz ve altın: hepsi bir arada.");
    expect(pageSentence(xu({}), null)).toBe("BIST, ABD, kripto, döviz ve altın: hepsi bir arada.");
  });
});

describe("the watch list's line", () => {
  it("counts what is up and down, in Turkish", () => {
    expect(watchLead([])).toBeNull();
    expect(watchLead([q("bist", 1), q("kripto", 2), q("abd", -1)])).toBe("İzlediklerinden 2’si bugün yukarıda, 1’i aşağıda.");
    expect(watchLead([q("bist", 1), q("kripto", 2)])).toBe("İzlediklerinin hepsi bugün yukarıda.");
    expect(watchLead([q("bist", -1), q("kripto", -2)])).toBe("İzlediklerinin hepsi bugün aşağıda.");
    expect(watchLead([q("bist", 1), q("bist", null)])).toBe("İzlediklerinden 1’i bugün yukarıda.");
    expect(watchLead([q("bist", -1), q("bist", 0)])).toBe("İzlediklerinden 1’i bugün aşağıda.");
    expect(watchLead([q("bist", 0)])).toBe("İzlediklerin bugün yerinde duruyor.");
  });
});

describe("counts and table names", () => {
  it("names shares and indices apart, and the order", () => {
    const items = [q("endeks", 1), q("bist", 1), q("bist", 2)];
    expect(countSentence("bist", items, "islem", false)).toBe("2 hisse ve 1 endeks · en çok işlem görene göre sıralı.");
    expect(countSentence("kripto", [q("kripto", 1)], "yukselen", true)).toBe("Aramana uyan 1 kripto para · en çok yükselene göre sıralı.");
    expect(countSentence("izlediklerim", items, "eklenis", false)).toBe("3 sembol · eklediğin sıraya göre sıralı.");
    expect(tableLabel("bist", "ad", 631)).toBe("BIST hisseleri, ada göre sıralı, 631 satır");
    expect(tableLabel("izlediklerim", "ad", 3, "Kripto")).toBe("Kripto, ada göre sıralı, 3 satır");
  });
});
