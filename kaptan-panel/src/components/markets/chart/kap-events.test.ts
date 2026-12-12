import { eventWord, indexAtOrAfter, isSignal, latestPrice, placeEvents, sinceReaction, type ChartEvent } from "./kap-events";

const at = (hhmm: string, day = "2026-12-11") => `${day}T${hhmm}:00+03:00`;
const points = [
  { t: at("10:00"), v: 100 },
  { t: at("10:05"), v: 101 },
  { t: at("10:10"), v: 99 },
  { t: at("10:15"), v: 104 },
];
const ev = (t: string, type: ChartEvent["event_type"] = "E1", index = 1): ChartEvent => ({ t, disclosure_index: index, title: "Pay geri alımı", event_type: type });

describe("KAPtan's class in plain words", () => {
  it("names every class the way a non-trader reads it", () => {
    expect(eventWord("E1")).toBe("Şirket kendi payını aldı");
    expect(eventWord("E2")).toBe("Yönetici/ortak alım yaptı");
    expect(eventWord("E3")).toBe("Önemli iş/ihale");
    expect(eventWord("E4")).toBe("Finansal sonuç");
    expect(eventWord("FILTER")).toBe("Önemsiz bulundu");
    expect(eventWord("IGNORE")).toBe("Önemsiz bulundu");
    expect(eventWord(null)).toBe("Henüz sınıflanmadı");
  });

  it("tells the four signal classes from the rest", () => {
    expect(["E1", "E2", "E3", "E4"].every((t) => isSignal(t as ChartEvent["event_type"]))).toBe(true);
    expect(isSignal("FILTER")).toBe(false);
    expect(isSignal("IGNORE")).toBe(false);
    expect(isSignal(null)).toBe(false);
  });
});

describe("the first price at or after a moment", () => {
  it("finds the exact bar or the next one", () => {
    expect(indexAtOrAfter(points, at("10:05"))).toBe(1);
    expect(indexAtOrAfter(points, at("10:06"))).toBe(2);
    expect(indexAtOrAfter(points, at("09:12"))).toBe(0);
  });

  it("is null after the last price, for an empty line and for a broken time", () => {
    expect(indexAtOrAfter(points, at("10:16"))).toBeNull();
    expect(indexAtOrAfter([], at("10:00"))).toBeNull();
    expect(indexAtOrAfter(points, "dün")).toBeNull();
  });
});

describe("where a disclosure sits on the line", () => {
  it("sits on the first price after it was published", () => {
    expect(placeEvents(points, [ev(at("10:07"))]).map((p) => p.index)).toEqual([2]);
  });

  it("sits at the start when it came before the first price, at the end when it came after the last", () => {
    const placed = placeEvents(points, [ev(at("09:30"), "E2", 2), ev(at("11:00"), "E3", 3)]);
    expect(placed.map((p) => [p.event.disclosure_index, p.index])).toEqual([
      [2, 0],
      [3, 3],
    ]);
  });

  it("keeps time order and drops a disclosure with a broken time or an empty line", () => {
    expect(placeEvents(points, [ev(at("10:12"), "E1", 9), ev(at("10:01"), "E4", 8), ev("??", "E1", 7)]).map((p) => p.event.disclosure_index)).toEqual([8, 9]);
    expect(placeEvents([], [ev(at("10:01"))])).toEqual([]);
  });
});

describe("the latest price a reaction is measured to", () => {
  it("is the quote when it is at least as new as the line", () => {
    expect(latestPrice(points, 105, at("10:20"))).toEqual({ t: at("10:20"), v: 105 });
  });

  it("is the line's last point when the quote is older, has no time or is missing", () => {
    expect(latestPrice(points, 105, at("10:01"))).toEqual(points[3]);
    expect(latestPrice(points, 105, null)).toEqual(points[3]);
    expect(latestPrice(points, null, at("10:20"))).toEqual(points[3]);
  });

  it("is the quote alone when there is no line, and nothing when there is neither", () => {
    expect(latestPrice([], 105, at("10:20"))).toEqual({ t: at("10:20"), v: 105 });
    expect(latestPrice([], null, null)).toBeNull();
  });
});

describe("Yayımlandığından beri", () => {
  it("measures from the first price after publication to the latest price", () => {
    const r = sinceReaction(points, at("10:07"), { t: at("10:20"), v: 104.94 });
    expect(r?.from).toEqual(points[2]);
    expect(r?.ratio).toBeCloseTo(0.06);
    expect(r?.abs).toBeCloseTo(5.94);
  });

  it("counts a disclosure published before the open from the opening price", () => {
    expect(sinceReaction(points, at("08:30"), { t: at("10:20"), v: 110 })?.from).toEqual(points[0]);
  });

  it("is hidden when the disclosure is older than the line can tell", () => {
    expect(sinceReaction(points, at("14:00", "2026-12-09"), { t: at("10:20"), v: 110 })).toBeNull();
  });

  it("is hidden when no price came after publication", () => {
    expect(sinceReaction(points, at("10:30"), { t: at("10:40"), v: 110 })).toBeNull();
  });

  it("is hidden when nothing happened since that price (the latest is the same moment)", () => {
    expect(sinceReaction(points, at("10:12"), points[3]!)).toBeNull();
  });

  it("is hidden without a latest price or with an unusable start", () => {
    expect(sinceReaction(points, at("10:07"), null)).toBeNull();
    expect(sinceReaction([{ t: at("10:00"), v: 0 }, { t: at("10:05"), v: 3 }], at("09:59"), { t: at("10:05"), v: 3 })).toBeNull();
  });
});
