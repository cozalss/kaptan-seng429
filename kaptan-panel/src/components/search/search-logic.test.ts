import { describe, expect, it } from "vitest";
import { foldTr } from "@/lib/company/fold";
import { allPageRows, marketRows, opensPalette, pageRows, rowsOf } from "./search-logic";

describe("page results in the search", () => {
  it("folds Turkish letters so plain typing finds a page", () => {
    expect(foldTr("Önemli Yardım İŞ")).toBe("onemli yardim is");
  });

  it("finds the important-disclosures page by its name, with or without Turkish letters", () => {
    for (const q of ["önemli", "onemli", "Önem"]) expect(pageRows(q).map((r) => r.to)).toContain("/onemli");
  });

  it("finds help and the calendar by a word of what they hold", () => {
    expect(pageRows("sözlük").map((r) => r.to)).toEqual(["/yardim"]);
    expect(pageRows("bilanço").map((r) => r.to)).toEqual(["/takvim"]);
    expect(pageRows("öğrendim").map((r) => r.to)).toEqual(["/ogrendiklerim"]);
  });

  it("marks page rows as pages and needs two letters", () => {
    expect(pageRows("takvim")[0]).toMatchObject({ kind: "page", title: "Takvim" });
    expect(pageRows("t")).toEqual([]);
  });

  it("does not answer a company code with a page", () => {
    expect(pageRows("THYAO")).toEqual([]);
  });
});

describe("the Ctrl+K palette", () => {
  it("opens on Ctrl or Cmd + K only", () => {
    expect(opensPalette({ key: "k", ctrlKey: true, metaKey: false })).toBe(true);
    expect(opensPalette({ key: "K", ctrlKey: false, metaKey: true })).toBe(true);
    expect(opensPalette({ key: "k", ctrlKey: false, metaKey: false })).toBe(false);
    expect(opensPalette({ key: "/", ctrlKey: true, metaKey: false })).toBe(false);
  });

  it("lists every screen before anything is typed, Öneriler among them", () => {
    const rows = allPageRows();
    expect(rows.every((r) => r.kind === "page")).toBe(true);
    expect(rows.map((r) => r.to)).toContain("/oneriler");
    expect(pageRows("öneri").map((r) => r.to)).toContain("/oneriler");
  });
});

describe("price results (Piyasalar)", () => {
  const markets = {
    results: [
      { segment: "bist" as const, code: "FRZTS", name: "FARAZİ TEKSTİL A.Ş.", exchange_tr: "Borsa İstanbul" },
      { segment: "abd" as const, code: "FRZR", name: "Farazi Robotics", exchange_tr: "Nasdaq" },
      { segment: "kripto" as const, code: "BTC", name: "Bitcoin", exchange_tr: "Kripto" },
    ],
  };

  it("a BIST share is its price page by code; the rest read by name and go to their price page", () => {
    expect(marketRows(markets)).toEqual([
      { key: "m-bist:FRZTS", to: "/piyasalar/bist/FRZTS", title: "FRZTS fiyatı", sub: "Farazi Tekstil · Borsa İstanbul", kind: "market" },
      { key: "m-abd:FRZR", to: "/piyasalar/abd/FRZR", title: "Farazi Robotics", sub: "FRZR · Nasdaq", kind: "market" },
      { key: "m-kripto:BTC", to: "/piyasalar/kripto/BTC", title: "Bitcoin", sub: "BTC · Kripto", kind: "market" },
    ]);
    expect(marketRows(null)).toEqual([]);
  });

  it("sits after the companies and before the disclosures", () => {
    const result = {
      companies: [{ ticker: "FRZTS", name: "FARAZİ TEKSTİL A.Ş.", sector: "Tekstil" }],
      disclosures: [{ disclosure_index: 7, subject: "Özel durum", company_name: "FARAZİ TEKSTİL A.Ş.", published_at: "2027-01-11T08:00:00Z" }],
    } as unknown as Parameters<typeof rowsOf>[0];
    expect(rowsOf(result, markets).map((r) => r.kind)).toEqual(["company", "market", "market", "market", "disclosure"]);
    expect(rowsOf(null, markets)).toHaveLength(3);
  });

  it("finds the Piyasalar page by the words people use for prices", () => {
    for (const q of ["piyasa", "döviz", "altin", "fiyat"]) expect(pageRows(q).map((r) => r.to)).toContain("/piyasalar");
  });
});
