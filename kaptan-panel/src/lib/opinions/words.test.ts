import type { Consensus } from "@/lib/domain/opinions";
import { op } from "./opinions.test-utils";
import {
  ageNote,
  changeWord,
  consensusSentence,
  distanceSentence,
  fmtMoney,
  fmtOpinionDate,
  isOld,
  monthsSince,
  ratingGloss,
  sourceName,
  summaryHead,
  summaryOf,
  templateSummary,
} from "./words";

const NOW = Date.parse("2027-01-11T10:40:00Z");


describe("fmtMoney", () => {
  it("writes the unit after the number with a no-break space, Turkish digits", () => {
    expect(fmtMoney(1234.5, "TRY")).toBe("1.234,50 ₺");
    expect(fmtMoney(182.4, "USD")).toBe("182,40 $");
  });
  it("a missing value is a dash", () => {
    expect(fmtMoney(null, "TRY")).toBe("—");
  });
});

describe("fmtOpinionDate", () => {
  it("reads a plain day as the panel's one date style", () => {
    expect(fmtOpinionDate("2026-11-04")).toBe("4 Kasım 2026");
  });
});

describe("sourceName", () => {
  it("names each source in words", () => {
    expect(sourceName("isyatirim")).toBe("İş Yatırım takip listesi");
    expect(sourceName("hedeffiyat")).toBe("hedeffiyat.com.tr");
    expect(sourceName("yahoo")).toBe("Yahoo Finance");
  });
});

describe("ratingGloss", () => {
  it("glosses a known label by what it means", () => {
    expect(ratingGloss("Endeks Üstü Getiri", "olumlu")).toBe("kurum bu hissenin borsanın genelinden iyi gideceğini düşünüyor");
    expect(ratingGloss("Overweight", "olumlu")).toBe("kurum bu hissenin borsanın genelinden iyi gideceğini düşünüyor");
    expect(ratingGloss("endekse paralel", "notr")).toBe("kurum bu hissenin borsanın geneliyle benzer gideceğini düşünüyor");
    expect(ratingGloss("Underperform", "olumsuz")).toBe("kurum bu hissenin borsanın genelinden kötü gideceğini düşünüyor");
    expect(ratingGloss("Ö.Y.", "gorus_yok")).toBe("kurum şu an bir görüş bildirmiyor");
  });
  it("falls back to the class for a label it does not know", () => {
    expect(ratingGloss("AL", "olumlu")).toBe("kurum bu hissenin fiyatının yükseleceğini düşünüyor");
    expect(ratingGloss("Akumulieren", "olumlu")).toBe("kurum bu hissenin fiyatının yükseleceğini düşünüyor");
    expect(ratingGloss("TUT", "notr")).toBe("kurum belirgin bir yön beklemiyor");
    expect(ratingGloss("SAT", "olumsuz")).toBe("kurum bu hissenin fiyatının düşeceğini düşünüyor");
    expect(ratingGloss("—", "gorus_yok")).toBe("kurum şu an bir görüş bildirmiyor");
  });
});

describe("changeWord", () => {
  it("says the change plainly, nothing for none", () => {
    expect(changeWord("up")).toBe("Yükseltti");
    expect(changeWord("down")).toBe("Düşürdü");
    expect(changeWord("init")).toBe("İlk görüşü");
    expect(changeWord("same")).toBe("Değiştirmedi");
    expect(changeWord(null)).toBeNull();
  });
});

describe("distanceSentence", () => {
  it("measures today's price against the target, never as a gain", () => {
    expect(distanceSentence(334, 490)).toBe("Bugünkü fiyat hedefin %32 altında.");
    expect(distanceSentence(525, 500)).toBe("Bugünkü fiyat hedefin %5 üstünde.");
    expect(distanceSentence(499, 500)).toBe("Bugünkü fiyat hedefe çok yakın.");
  });
  it("says nothing without both numbers", () => {
    expect(distanceSentence(null, 500)).toBeNull();
    expect(distanceSentence(334, null)).toBeNull();
    expect(distanceSentence(334, 0)).toBeNull();
  });
});

describe("monthsSince / isOld / ageNote", () => {
  it("counts whole months, Istanbul days", () => {
    expect(monthsSince("2027-01-04", NOW)).toBe(0);
    expect(monthsSince("2026-12-11", NOW)).toBe(1);
    expect(monthsSince("2026-12-12", NOW)).toBe(0);
    expect(monthsSince("2025-11-03", NOW)).toBe(14);
  });
  it("an opinion is old past twelve months or when the server says so", () => {
    expect(isOld(op({ date: "2025-11-03" }), NOW)).toBe(true);
    expect(isOld(op({ date: "2026-12-01", old: true }), NOW)).toBe(true);
    expect(isOld(op({ date: "2026-12-01" }), NOW)).toBe(false);
  });
  it("words the age of an old opinion", () => {
    expect(ageNote(op({ date: "2025-11-03" }), NOW)).toBe("Bu görüş 14 ay önce verildi; kurum yenilememiş olabilir.");
    expect(ageNote(op({ date: "2026-12-01" }), NOW)).toBeNull();
    // The server's flag wins even on the edge of a year.
    expect(ageNote(op({ date: "2026-01-12", old: true }), NOW)).toBe("Bu görüş 11 ay önce verildi; kurum yenilememiş olabilir.");
  });
});

describe("templateSummary", () => {
  it("a raised target", () => {
    expect(templateSummary(op())).toBe("Misal Yatırım hedefini 41,20 ₺’dan 46,50 ₺’ya yükseltti; görüşü “AL”.");
  });
  it("a lowered target in dollars, with a changed label", () => {
    const s = templateSummary(op({ currency: "USD", target: 355, prior_target: 360, rating_raw: "Overweight", prior_rating_raw: "Buy", change: "down" }));
    expect(s).toBe("Misal Yatırım hedefini 360,00 $’dan 355,00 $’a indirdi; görüşünü “Buy” yerine “Overweight” yaptı.");
  });
  it("a changed label with the same target", () => {
    expect(templateSummary(op({ prior_target: 46.5, prior_rating_raw: "TUT" }))).toBe("Misal Yatırım görüşünü “TUT” yerine “AL” yaptı; hedef 46,50 ₺.");
    expect(templateSummary(op({ prior_target: null, target: null, prior_rating_raw: "TUT" }))).toBe("Misal Yatırım görüşünü “TUT” yerine “AL” yaptı.");
  });
  it("a kept target, a first opinion, no target, no opinion", () => {
    expect(templateSummary(op({ prior_target: 46.5, change: "same" }))).toBe("Misal Yatırım hedefini 46,50 ₺’da tuttu; görüşü “AL”.");
    expect(templateSummary(op({ change: "init", prior_target: null, prior_rating_raw: null }))).toBe("Misal Yatırım ilk görüşünü verdi: “AL”, hedef 46,50 ₺.");
    expect(templateSummary(op({ change: "init", target: null, prior_target: null, prior_rating_raw: null }))).toBe("Misal Yatırım ilk görüşünü verdi: “AL”.");
    expect(templateSummary(op({ target: null, prior_target: null, change: null }))).toBe("Misal Yatırım görüşü “AL”; hedef fiyat vermedi.");
    expect(templateSummary(op({ rating: "gorus_yok", rating_raw: "Ö.Y.", target: null }))).toBe("Misal Yatırım bu hisse için şu an görüş bildirmiyor (“Ö.Y.”).");
  });
});

describe("summaryHead / summaryOf", () => {
  it("drops the trailing date note (the row prints the date and that day's price itself)", () => {
    expect(summaryHead("Misal Yatırım hedefini 508,50 ₺’de tuttu, görüşü “AL”. (5 Kasım 2026; o gün fiyat 291,25 ₺)")).toBe("Misal Yatırım hedefini 508,50 ₺’de tuttu, görüşü “AL”.");
    expect(summaryHead("Misal Yatırım görüşü “AL” (yeni).")).toBe("Misal Yatırım görüşü “AL” (yeni).");
  });
  it("uses the server's sentence, and the template only when it is empty", () => {
    expect(summaryOf(op({ summary_tr: "Sunucunun cümlesi." }))).toBe("Sunucunun cümlesi.");
    expect(summaryOf(op({ summary_tr: "  " }))).toBe(templateSummary(op()));
  });
});

describe("consensusSentence", () => {
  const c: Consensus = { source: "yahoo", as_of: "2027-01-08", count: 14, positive: 12, neutral: 2, negative: 0, target_low: 315, target_mid: 462, target_high: 585, currency: "TRY" };
  it("counts, the middle and the ends of the targets, the source and its day", () => {
    expect(consensusSentence(c)).toEqual({
      counts: "14 kurumdan 12’si olumlu, 2’si nötr; olumsuz yok.",
      targets: "Hedeflerin ortası 462,00 ₺ (en düşük 315,00 ₺, en yüksek 585,00 ₺).",
      source: "Kaynak: Yahoo Finance, 8 Ocak 2027.",
    });
  });
  it("no targets, nothing missing, and an empty count", () => {
    const s = consensusSentence({ ...c, source: "hedeffiyat", positive: 10, neutral: 3, negative: 1, target_low: null, target_mid: null, target_high: null });
    expect(s.counts).toBe("14 kurumdan 10’u olumlu, 3’ü nötr, 1’i olumsuz.");
    expect(s.targets).toBeNull();
    expect(s.source).toBe("Kaynak: hedeffiyat.com.tr, 8 Ocak 2027.");
    expect(consensusSentence({ ...c, count: 0, positive: 0, neutral: 0 }).counts).toBe("Bu kaynakta görüş sayısı yok.");
    expect(consensusSentence({ ...c, positive: 0, neutral: 0, negative: 0 }).counts).toBe("14 kurum; görüşlerin dağılımı verilmemiş.");
    expect(consensusSentence({ ...c, target_low: null, target_high: null }).targets).toBe("Hedeflerin ortası 462,00 ₺.");
  });
});
