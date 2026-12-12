import type { MarketQuote } from "@/lib/domain/markets";
import { dayWord, defaultRange, priceFormatOf, detailSentence, emptyLineText, historyNote, listSegmentOf, marketName, parseMarketParams, pollEveryMs, quoteChangeWord, SEGMENT_TAB } from "./detail-words";

/** Monday 11 January 2027, 13:40 in Istanbul (the test double's clock). */
const NOW = Date.parse("2027-01-11T13:40:00+03:00");

function quote(over: Partial<MarketQuote> = {}): MarketQuote {
  return {
    segment: "bist",
    code: "KRGCL",
    name: "KORU ÇELİK A.Ş.",
    currency: "TRY",
    price: 33.48,
    change: 0.35,
    change_pct: 1.05,
    day_high: 33.9,
    day_low: 32.8,
    volume: 1_200_000,
    turnover: 40_000_000,
    year_high: 41,
    year_low: 25,
    market_cap: 12_000_000_000,
    as_of: "2027-01-11T13:25:00+03:00",
    market_state: "open",
    sector: "Metal",
    badges: [],
    kaptan: { pending_proposal: false, kap_today: 0, held: false },
    watched: false,
    ...over,
  };
}

describe("the route's segment and code", () => {
  it("accepts a known market and a code, upper-cased", () => {
    expect(parseMarketParams("bist", "krgcl")).toEqual({ segment: "bist", code: "KRGCL" });
    expect(parseMarketParams("abd", "BRK-B")).toEqual({ segment: "abd", code: "BRK-B" });
    expect(parseMarketParams("endeks", "XU100")).toEqual({ segment: "endeks", code: "XU100" });
    expect(parseMarketParams("doviz", "usd%74ry")).toEqual({ segment: "doviz", code: "USDTRY" });
  });

  it("refuses a list-only tab, an unknown market and a malformed code", () => {
    expect(parseMarketParams("izlediklerim", "KRGCL")).toBeNull();
    expect(parseMarketParams("borsa", "KRGCL")).toBeNull();
    expect(parseMarketParams("bist", "KRG.CL")).toBeNull();
    expect(parseMarketParams("bist", "ÇOKUZUNBİRKOD")).toBeNull();
    expect(parseMarketParams("bist", "%E0%A4%A")).toBeNull();
  });
});

describe("where an instrument lives", () => {
  it("files an index under the market of its shares", () => {
    expect(listSegmentOf({ segment: "endeks", code: "XU100" })).toBe("bist");
    expect(listSegmentOf({ segment: "endeks", code: "SPX" })).toBe("abd");
    expect(listSegmentOf({ segment: "kripto", code: "BTC" })).toBe("kripto");
    expect(SEGMENT_TAB.doviz).toBe("Döviz & altın");
  });

  it("names the market in words", () => {
    expect(marketName({ segment: "bist", code: "KRGCL" })).toBe("Borsa İstanbul");
    expect(marketName({ segment: "abd", code: "FRZR" })).toBe("ABD borsası");
    expect(marketName({ segment: "kripto", code: "BTC" })).toBe("Kripto");
    expect(marketName({ segment: "doviz", code: "USDTRY" })).toBe("Döviz");
    expect(marketName({ segment: "doviz", code: "ALTIN" })).toBe("Altın");
    expect(marketName({ segment: "endeks", code: "XU030" })).toBe("Borsa İstanbul endeksi");
    expect(marketName({ segment: "endeks", code: "NDX" })).toBe("ABD endeksi");
  });
});

describe("the day a price belongs to", () => {
  it("is today, yesterday, a weekday this week or a date", () => {
    expect(dayWord("2027-01-11T10:05:00+03:00", NOW)).toEqual({ plain: "bugün", acc: "bugünü" });
    expect(dayWord("2027-01-08T18:10:00+03:00", NOW)).toEqual({ plain: "cuma günü", acc: "cuma gününü" });
    expect(dayWord("2027-01-10T18:10:00+03:00", NOW)).toEqual({ plain: "dün", acc: "dünü" });
    expect(dayWord("2026-12-31T18:10:00+03:00", NOW)).toEqual({ plain: "31 Aralık", acc: "31 Aralık gününü" });
  });

  it("counts a US close after midnight as the night before", () => {
    expect(dayWord("2027-01-09T00:00:00+03:00", NOW)).toEqual({ plain: "cuma günü", acc: "cuma gününü" });
  });
});

describe("the page's sentence", () => {
  it("says where an open share is today", () => {
    expect(detailSentence(quote(), NOW)).toBe("Koru Çelik bugün %1,1 yukarıda.");
    expect(detailSentence(quote({ change_pct: -0.84 }), NOW)).toBe("Koru Çelik bugün %0,84 aşağıda.");
    expect(detailSentence(quote({ change_pct: 0 }), NOW)).toBe("Koru Çelik bugün dünle aynı yerde.");
  });

  it("says how a closed market ended its day", () => {
    const fri = { market_state: "closed" as const, as_of: "2027-01-08T18:10:00+03:00" };
    expect(detailSentence(quote({ ...fri, change_pct: -1.05 }), NOW)).toBe("Koru Çelik cuma gününü %1,1 aşağıda bitirdi.");
    expect(detailSentence(quote({ ...fri, change_pct: 0 }), NOW)).toBe("Koru Çelik cuma gününü değişmeden bitirdi.");
  });

  it("reads crypto over 24 hours", () => {
    const btc = quote({ segment: "kripto", code: "BTC", name: "Bitcoin", currency: "USD", market_state: "always", kaptan: null, change_pct: 2.3 });
    expect(detailSentence(btc, NOW)).toBe("Bitcoin son 24 saatte %2,3 yukarıda.");
    expect(detailSentence({ ...btc, change_pct: 0 }, NOW)).toBe("Bitcoin son 24 saatte aynı yerde.");
  });

  it("is honest when a number is missing", () => {
    expect(detailSentence(quote({ price: null, change_pct: null }), NOW)).toBe("Koru Çelik için şu an bir fiyat yok.");
    expect(detailSentence(quote({ change_pct: null }), NOW)).toBe("Koru Çelik şu an 33,48\u00a0₺.");
  });
});

describe("the word under the big price", () => {
  it("says which day the change is about", () => {
    expect(quoteChangeWord(quote(), NOW)).toBe("bugün");
    expect(quoteChangeWord(quote({ market_state: "always" }), NOW)).toBe("son 24 saatte");
    expect(quoteChangeWord(quote({ market_state: "closed", as_of: "2027-01-08T18:10:00+03:00" }), NOW)).toBe("cuma günü");
    expect(quoteChangeWord(quote({ market_state: "closed", as_of: null }), NOW)).toBe("son kapanışta");
  });
});

describe("the range the page opens on", () => {
  it("is 1G while the market trades or traded today, otherwise 1A", () => {
    expect(defaultRange(quote(), NOW)).toBe("1g");
    expect(defaultRange(quote({ market_state: "always" }), NOW)).toBe("1g");
    expect(defaultRange(quote({ market_state: "closed", as_of: "2027-01-11T10:05:00+03:00" }), NOW)).toBe("1g");
    expect(defaultRange(quote({ market_state: "pre", as_of: "2027-01-09T00:00:00+03:00" }), NOW)).toBe("1a");
    expect(defaultRange(quote({ market_state: "closed", as_of: null }), NOW)).toBe("1a");
  });
});

describe("a chart with too little to draw", () => {
  it("explains why", () => {
    expect(emptyLineText("1g", quote({ price: null }))).toBe("Kayıtlı bir fiyat olmadığı için çizecek bir şey yok.");
    expect(emptyLineText("1g", quote())).toBe("Bugünün çizgisi henüz yok; işlem başlayınca burada çizilir.");
    expect(emptyLineText("1y", quote())).toBe("Bu dönem için çizecek kadar fiyat yok.");
  });

  it("notes a history shorter than the range", () => {
    const pts = (from: string) => [
      { t: from, v: 1 },
      { t: "2027-01-11T13:25:00+03:00", v: 2 },
    ];
    expect(historyNote("5y", pts("2025-03-04T18:10:00+03:00"))).toBe("Çizgi 4 Mart 2025 tarihinde başlıyor; daha eski fiyatı elimde yok.");
    expect(historyNote("1y", pts("2026-01-12T18:10:00+03:00"))).toBeNull();
    expect(historyNote("1g", pts("2027-01-11T12:00:00+03:00"))).toBeNull();
    expect(historyNote("1a", [])).toBeNull();
  });
});

describe("how often the price is asked again", () => {
  it("follows the market's pace while it trades and rests when it is closed", () => {
    expect(pollEveryMs(quote({ segment: "kripto", market_state: "always" }))).toBe(5_000);
    expect(pollEveryMs(quote({ segment: "abd", market_state: "open" }))).toBe(15_000);
    expect(pollEveryMs(quote({ segment: "doviz", market_state: "open" }))).toBe(15_000);
    expect(pollEveryMs(quote({ segment: "endeks", code: "SPX", market_state: "open" }))).toBe(15_000);
    expect(pollEveryMs(quote())).toBe(30_000);
    expect(pollEveryMs(quote({ market_state: "closed" }))).toBe(300_000);
    expect(pollEveryMs(quote({ segment: "abd", market_state: "pre" }))).toBe(300_000);
    expect(pollEveryMs(undefined)).toBe(30_000);
    // Closed, three minutes before BIST's Monday opening session: asked again within a minute of it.
    const now = Date.parse("2026-12-14T09:37:00+03:00");
    expect(now + pollEveryMs(quote({ market_state: "closed" }), now)).toBeLessThanOrEqual(Date.parse("2026-12-14T09:41:00+03:00"));
  });
});

describe("one price format per page", () => {
  it("keeps the price's decimals for every amount and scale label", () => {
    const usd = priceFormatOf(quote({ segment: "abd", code: "FRZR", currency: "USD", price: 34.57 }));
    expect(usd(0.39)).toBe("0,39\u00a0$");
    expect(usd(1234.5)).toBe("1.234,50\u00a0$");
    expect(priceFormatOf(quote({ segment: "doviz", code: "USDTRY", price: 34.2117 }))(0.0123)).toBe("0,0123\u00a0₺");
    expect(priceFormatOf(quote({ segment: "kripto", code: "FRZT", currency: "USD", price: 0.01462 }))(0.0003)).toBe("0,00030\u00a0$");
    expect(priceFormatOf(quote({ segment: "endeks", code: "XU100", price: 10842.31 }))(84.5)).toBe("84,50");
    expect(priceFormatOf(quote({ price: null }))(3)).toBe("3,00\u00a0₺");
  });
});
