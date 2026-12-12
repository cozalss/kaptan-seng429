import { describe, expect, it } from "vitest";
import { changeWords, displayName, fmtBigMoney, fmtChange, fmtChangePct, fmtQuotePrice, monogram, priceParts } from "./format";

const NB = " ";

describe("market prices in Turkish", () => {
  it("a lira price has two decimals and the sign after it", () => {
    expect(fmtQuotePrice({ segment: "bist", code: "KRGCL", currency: "TRY", price: 312.75 })).toBe(`312,75${NB}₺`);
    expect(fmtQuotePrice({ segment: "bist", code: "KRGCL", currency: "TRY", price: 1234.5 })).toBe(`1.234,50${NB}₺`);
  });

  it("a dollar price: two decimals from one dollar up, four significant digits under it", () => {
    expect(fmtQuotePrice({ segment: "abd", code: "FRZR", currency: "USD", price: 182.4 })).toBe(`182,40${NB}$`);
    expect(fmtQuotePrice({ segment: "kripto", code: "BTC", currency: "USD", price: 97412.5 })).toBe(`97.412,50${NB}$`);
    expect(fmtQuotePrice({ segment: "kripto", code: "FRZK", currency: "USD", price: 0.000032318 })).toBe(`0,00003232${NB}$`);
    expect(fmtQuotePrice({ segment: "kripto", code: "FRZK", currency: "USD", price: 0.4512 })).toBe(`0,4512${NB}$`);
  });

  it("an index is points with no unit; a currency gets four decimals on its own page", () => {
    expect(fmtQuotePrice({ segment: "endeks", code: "XU100", currency: "TRY", price: 10842.31 })).toBe("10.842,31");
    expect(fmtQuotePrice({ segment: "doviz", code: "USDTRY", currency: "TRY", price: 42.9135 })).toBe(`42,91${NB}₺`);
    expect(fmtQuotePrice({ segment: "doviz", code: "USDTRY", currency: "TRY", price: 42.9135 }, true)).toBe(`42,9135${NB}₺`);
    expect(fmtQuotePrice({ segment: "doviz", code: "ALTIN", currency: "TRY", price: 2915.4 }, true)).toBe(`2.915,40${NB}₺`);
  });

  it("no price is a dash, never a zero", () => {
    expect(fmtQuotePrice({ segment: "bist", code: "KRGCL", currency: "TRY", price: null })).toBe("—");
  });

  it("splits a price for rolling digits: the number, its decimals and its unit", () => {
    expect(priceParts({ segment: "bist", code: "KRGCL", currency: "TRY", price: 312.75 })).toEqual({ n: 312.75, digits: 2, suffix: `${NB}₺` });
    expect(priceParts({ segment: "endeks", code: "XU100", currency: "TRY", price: 10842.31 })).toEqual({ n: 10842.31, digits: 2, suffix: "" });
    expect(priceParts({ segment: "kripto", code: "FRZK", currency: "USD", price: 0.000032318 })).toEqual({ n: 0.000032318, digits: 8, suffix: `${NB}$` });
  });

  it("a change in percent: the sign always written, % before the number, two decimals, U+2212 for a fall", () => {
    expect(fmtChangePct(1.05)).toBe("+%1,05");
    expect(fmtChangePct(-0.85)).toBe("−%0,85");
    expect(fmtChangePct(0)).toBe("%0,00");
    expect(fmtChangePct(0.001)).toBe("%0,00");
    expect(fmtChangePct(-0.004)).toBe("%0,00");
    expect(fmtChangePct(12.5)).toBe("+%12,50");
    expect(fmtChangePct(null)).toBe("—");
  });

  it("a change in money keeps its unit", () => {
    expect(fmtChange(3.25, "TRY")).toBe(`+3,25${NB}₺`);
    expect(fmtChange(-0.42, "USD")).toBe(`−0,42${NB}$`);
    expect(fmtChange(0, "USD")).toBe(`0,00${NB}$`);
    expect(fmtChange(-0.0000123, "USD")).toBe(`−0,0000123${NB}$`);
  });

  it("big amounts in words, not abbreviations", () => {
    expect(fmtBigMoney(4_200_000_000, "TRY")).toBe(`4,2 milyar${NB}₺`);
    expect(fmtBigMoney(812_000_000, "TRY")).toBe(`812 milyon${NB}₺`);
    expect(fmtBigMoney(96_400, "TRY")).toBe(`96 bin${NB}₺`);
    expect(fmtBigMoney(31_000_000_000, "USD")).toBe(`31 milyar${NB}$`);
    expect(fmtBigMoney(1_250_000_000_000, "USD")).toBe(`1,3 trilyon${NB}$`);
    expect(fmtBigMoney(512, "TRY")).toBe(`512${NB}₺`);
    expect(fmtBigMoney(null, "TRY")).toBe("—");
  });

  it("an amount that rounds up to the next word moves to that word", () => {
    expect(fmtBigMoney(999_999, "TRY")).toBe(`1 milyon${NB}₺`);
    expect(fmtBigMoney(999_600_000, "TRY")).toBe(`1 milyar${NB}₺`);
    expect(fmtBigMoney(-999_999, "TRY")).toBe(`-1 milyon${NB}₺`);
    expect(fmtBigMoney(999.6, "TRY")).toBe(`1 bin${NB}₺`);
  });

  it("a change read aloud, so a screen reader never meets a bare minus sign", () => {
    expect(changeWords(1.05)).toBe("yüzde 1,05 yukarı");
    expect(changeWords(-0.85)).toBe("yüzde 0,85 aşağı");
    expect(changeWords(0)).toBe("değişmedi");
    expect(changeWords(null)).toBe("değişim bilgisi yok");
  });
});

describe("names and monograms", () => {
  it("a KAP name in capitals reads as a name, without the company form", () => {
    expect(displayName("DOĞU ENERJİ ÜRETİM A.Ş.")).toBe("Doğu Enerji Üretim");
    expect(displayName("KORU GAYRİMENKUL YO A.Ş.")).toBe("Koru Gayrimenkul YO");
    expect(displayName("TÜRK HAVA YOLLARI A.O.")).toBe("Türk Hava Yolları");
    expect(displayName("Farazi Robotics")).toBe("Farazi Robotics");
    expect(displayName("BIST 100")).toBe("BIST 100");
    expect(displayName("S&P 500")).toBe("S&P 500");
  });

  it("a disc carries two letters, or the sign of a currency or metal", () => {
    expect(monogram({ segment: "bist", code: "KRGCL" })).toBe("KR");
    expect(monogram({ segment: "doviz", code: "USDTRY" })).toBe("$");
    expect(monogram({ segment: "doviz", code: "EURTRY" })).toBe("€");
    expect(monogram({ segment: "doviz", code: "GBPTRY" })).toBe("£");
    expect(monogram({ segment: "doviz", code: "ALTIN" })).toBe("Au");
    expect(monogram({ segment: "doviz", code: "ONS" })).toBe("Au");
    expect(monogram({ segment: "endeks", code: "NDX" })).toBe("NQ");
    expect(monogram({ segment: "endeks", code: "SPX" })).toBe("SP");
    expect(monogram({ segment: "endeks", code: "XU100" })).toBe("100");
    expect(monogram({ segment: "endeks", code: "XU030" })).toBe("30");
    expect(monogram({ segment: "bist", code: "XUMAL" })).toBe("XU");
    expect(monogram({ segment: "abd", code: "F" })).toBe("F");
  });
});
