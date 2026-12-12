import { op } from "./opinions.test-utils";
import { applyFilters, changeCounts, feedQueryString, openingSentence, opinionsHref, parseFeedQuery, sortByDate } from "./feed";

const NOW = Date.parse("2027-01-11T10:40:00Z");

const rows = [
  op({ code: "KRGCL", name: "KORU ÇELİK A.Ş.", date: "2027-01-04", change: "up" }),
  op({ code: "ORNEK", name: "MİSAL ENERJİ A.Ş.", date: "2027-01-08", change: "down", institution: "Doğu Menkul" }),
  op({ code: "DMOOT", name: "DOĞU OTOMOTİV A.Ş.", date: "2026-12-20", change: "same" }),
  op({ code: "ORNCM", name: "MİSAL ÇİMENTO A.Ş.", date: "2026-11-01", change: "up" }),
  op({ code: "KRGTK", name: "KORU TEKNOLOJİ A.Ş.", date: "2027-01-08", change: null, institution: "Toros Yatırım" }),
];

describe("sortByDate", () => {
  it("newest first, then by code, then by institution; never by distance to the target", () => {
    expect(sortByDate(rows).map((o) => o.code)).toEqual(["KRGTK", "ORNEK", "KRGCL", "DMOOT", "ORNCM"]);
    expect(rows[0]?.code).toBe("KRGCL");
  });
});

describe("applyFilters", () => {
  it("keeps raised or lowered rows only when asked", () => {
    expect(applyFilters(rows, { change: "up", text: "" }).map((o) => o.code)).toEqual(["KRGCL", "ORNCM"]);
    expect(applyFilters(rows, { change: "down", text: "" }).map((o) => o.code)).toEqual(["ORNEK"]);
    expect(applyFilters(rows, { change: "all", text: "" })).toHaveLength(5);
  });
  it("matches the code or the name, Turkish letters folded", () => {
    expect(applyFilters(rows, { change: "all", text: "krg" }).map((o) => o.code)).toEqual(["KRGCL", "KRGTK"]);
    expect(applyFilters(rows, { change: "all", text: "çimento" }).map((o) => o.code)).toEqual(["ORNCM"]);
    expect(applyFilters(rows, { change: "all", text: "MISAL" }).map((o) => o.code)).toEqual(["ORNEK", "ORNCM"]);
    expect(applyFilters(rows, { change: "all", text: "  otomotiv " }).map((o) => o.code)).toEqual(["DMOOT"]);
    expect(applyFilters(rows, { change: "up", text: "ornek" })).toEqual([]);
  });
});

describe("changeCounts", () => {
  it("counts every row, the raised and the lowered", () => {
    expect(changeCounts(rows)).toEqual({ all: 5, up: 2, down: 1 });
  });
});

describe("openingSentence", () => {
  it("counts the last thirty days, raised and lowered", () => {
    expect(openingSentence("bist", rows, NOW)).toBe("Son 30 günde Borsa İstanbul hisseleri için 4 kurum görüşü geldi: 1 yükseltme, 1 düşürme.");
    expect(openingSentence("abd", rows.slice(2, 3), NOW)).toBe("Son 30 günde ABD hisseleri için 1 kurum görüşü geldi; yükseltme ya da düşürme yok.");
    expect(openingSentence("bist", rows.slice(0, 1), NOW)).toBe("Son 30 günde Borsa İstanbul hisseleri için 1 kurum görüşü geldi: 1 yükseltme, düşürme yok.");
    expect(openingSentence("bist", rows.slice(1, 2), NOW)).toBe("Son 30 günde Borsa İstanbul hisseleri için 1 kurum görüşü geldi: yükseltme yok, 1 düşürme.");
  });
  it("says so when nothing came lately, or nothing at all", () => {
    expect(openingSentence("bist", rows.slice(3, 4), NOW)).toBe("Son 30 günde Borsa İstanbul hisseleri için yeni bir kurum görüşü gelmedi.");
    expect(openingSentence("abd", [], NOW)).toBe("ABD hisseleri için henüz bir kurum görüşü toplamadım.");
  });
});

describe("parseFeedQuery / feedQueryString", () => {
  it("reads the market, the change and the text from the address; defaults are left out", () => {
    expect(parseFeedQuery(new URLSearchParams("piyasa=abd&degisim=dusen&ara=frz"))).toEqual({ market: "abd", change: "down", text: "frz" });
    expect(parseFeedQuery(new URLSearchParams("piyasa=xyz&degisim=?"))).toEqual({ market: "bist", change: "all", text: "" });
    expect(parseFeedQuery(new URLSearchParams(`ara=${"a".repeat(60)}`)).text).toHaveLength(40);
    expect(feedQueryString({ market: "bist", change: "all", text: " " })).toBe("");
    expect(feedQueryString({ market: "abd", change: "up", text: " krg " })).toBe("?piyasa=abd&degisim=yukselen&ara=krg");
  });
});

describe("opinionsHref", () => {
  it("opens the page on a market and a share", () => {
    expect(opinionsHref()).toBe("/piyasalar/kurumlar");
    expect(opinionsHref("abd", "FRZR")).toBe("/piyasalar/kurumlar?piyasa=abd&ara=FRZR");
  });
});
