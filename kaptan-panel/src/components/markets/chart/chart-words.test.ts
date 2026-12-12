import { axisEndLabels, baselineName, chartSummary, eventTime, periodLine, periodParts, pointTime, RANGE_LABEL, RANGE_NAME, rangeWord, reactionLine, scrubLine, signedAmount } from "./chart-words";

const tl = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0₺`;
const at = (day: string, hhmm: string) => `${day}T${hhmm}:00+03:00`;

describe("range names", () => {
  it("labels the tabs as Midas does and names them in words for the ear", () => {
    expect(Object.values(RANGE_LABEL)).toEqual(["1G", "1H", "1A", "3A", "1Y", "5Y"]);
    expect(Object.values(RANGE_NAME)).toEqual(["1 gün", "1 hafta", "1 ay", "3 ay", "1 yıl", "5 yıl"]);
  });

  it("says when the change happened", () => {
    expect(rangeWord("1g", false)).toBe("bugün");
    expect(rangeWord("1g", true)).toBe("son 24 saatte");
    expect(rangeWord("1h", false)).toBe("son 1 haftada");
    expect(rangeWord("1a", false)).toBe("son 1 ayda");
    expect(rangeWord("3a", false)).toBe("son 3 ayda");
    expect(rangeWord("1y", true)).toBe("son 1 yılda");
    expect(rangeWord("5y", false)).toBe("son 5 yılda");
  });

  it("names the waterline", () => {
    expect(baselineName("prev_close", false)).toBe("Dünkü kapanış");
    expect(baselineName("prev_close", true)).toBe("24 saat önce");
    expect(baselineName("start", false)).toBe("Başta");
  });
});

describe("the period's change line", () => {
  it("reads 1G against yesterday's close", () => {
    expect(periodLine("1g", { value: 309.5, kind: "prev_close" }, 312.75, tl, false)).toBe("Bugün, dünkü kapanışa göre +%1,05 (+3,25\u00a0₺)");
  });

  it("reads crypto's day against 24 hours ago", () => {
    expect(periodLine("1g", { value: 100, kind: "prev_close" }, 98, tl, true)).toBe("Son 24 saatte −%2,00 (−2,00\u00a0₺)");
  });

  it("reads a longer range against its start, and 1G without a close against the day's first price", () => {
    expect(periodLine("1h", { value: 300, kind: "start" }, 306.3, tl, false)).toBe("Son 1 haftada +%2,10 (+6,30\u00a0₺)");
    expect(periodLine("1g", { value: 300, kind: "start" }, 300, tl, false)).toBe("Bugün, günün ilk fiyatına göre %0,00 (0,00\u00a0₺)");
  });

  it("keeps the words and the figures apart, so only the figures take the gain or loss ink", () => {
    expect(periodParts("1a", { value: 200, kind: "start" }, 190, tl, false)).toEqual({ lead: "Son 1 ayda", figures: "−%5,00 (−10,00\u00a0₺)", ratio: -0.05 });
  });

  it("is missing when there is no waterline or latest price", () => {
    expect(periodParts("1a", null, 300, tl, false)).toBeNull();
    expect(periodLine("1a", null, 300, tl, false)).toBeNull();
    expect(periodLine("1a", { value: 300, kind: "start" }, null, tl, false)).toBeNull();
  });
});

describe("signed amounts", () => {
  it("writes the sign before the formatted amount", () => {
    expect(signedAmount(3.25, tl)).toBe("+3,25\u00a0₺");
    expect(signedAmount(-0.42, tl)).toBe("−0,42\u00a0₺");
    expect(signedAmount(0, tl)).toBe("0,00\u00a0₺");
  });
});

describe("times on the line", () => {
  it("prints the clock on 1G, the day and clock on 1H, the day on longer ranges", () => {
    expect(pointTime("1g", at("2026-12-11", "14:05"), false)).toBe("14:05");
    expect(pointTime("1g", at("2026-12-11", "14:05"), true)).toBe("11 Ara 14:05");
    expect(pointTime("1h", at("2026-12-11", "14:05"), false)).toBe("11 Ara 14:05");
    expect(pointTime("1a", at("2026-12-11", "14:05"), false)).toBe("11 Ara");
    expect(pointTime("1y", at("2026-12-11", "14:05"), true)).toBe("11 Ara 2026");
  });

  it("names the axis ends, with the day when the line runs over midnight and the year when it runs over new year", () => {
    expect(axisEndLabels("1g", at("2026-12-11", "10:00"), at("2026-12-11", "18:10"))).toEqual(["10:00", "18:10"]);
    expect(axisEndLabels("1g", at("2026-12-10", "14:05"), at("2026-12-11", "14:05"))).toEqual(["10 Ara 14:05", "11 Ara 14:05"]);
    expect(axisEndLabels("1y", at("2025-12-11", "18:10"), at("2026-12-11", "18:10"))).toEqual(["11 Ara 2025", "11 Ara 2026"]);
    expect(axisEndLabels("1a", at("2026-11-11", "18:10"), at("2026-12-11", "18:10"))).toEqual(["11 Kas", "11 Ara"]);
  });

  it("dates a disclosure in full", () => {
    expect(eventTime(at("2026-12-11", "09:12"))).toBe("11 Aralık 2026 09:12");
  });
});

describe("what the scrub and the screen reader say", () => {
  it("reads a picked point with its change against the waterline", () => {
    expect(scrubLine("14:05", 312.75, { value: 309.5, kind: "prev_close" }, tl, false)).toBe("14:05 · 312,75\u00a0₺ · dünkü kapanışa göre +%1,05");
    expect(scrubLine("11 Ara", 300, { value: 300, kind: "start" }, tl, false)).toBe("11 Ara · 300,00\u00a0₺ · başa göre %0,00");
    expect(scrubLine("11 Ara", 300, null, tl, false)).toBe("11 Ara · 300,00\u00a0₺");
  });

  it("sums the line up in one sentence", () => {
    expect(chartSummary("1h", [300, 299.1, 315, 312.75], tl, false)).toBe(
      "Son 1 haftanın fiyat çizgisi: 300,00\u00a0₺ ile başladı, en düşük 299,10\u00a0₺, en yüksek 315,00\u00a0₺; son fiyat 312,75\u00a0₺.",
    );
    expect(chartSummary("1g", [1, 2], tl, true)).toMatch(/^Son 24 saatin fiyat çizgisi/);
    expect(chartSummary("1g", [1, 2], tl, false)).toMatch(/^Bugünün fiyat çizgisi/);
  });

  it("says the reaction since a disclosure plainly", () => {
    const r = { from: { t: at("2026-12-11", "10:15"), v: 300 }, to: 309.6, abs: 9.6, ratio: 0.032 };
    expect(reactionLine(r, "1g", false, tl)).toEqual({ head: "Yayımlandığından beri +%3,20", sub: "İlk fiyat 10:15 · 300,00\u00a0₺, şimdi 309,60\u00a0₺" });
  });
});
