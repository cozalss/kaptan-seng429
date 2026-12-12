import { describe, expect, it } from "vitest";
import { dailyCloseMs, hasDailyClose, isTradingTime, istanbulAt, istanbulParts, venueClock } from "./markets-clock";

/** An Istanbul wall-clock time as an instant: "2027-01-11 13:40". */
const at = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istanbulAt(day, (h ?? 0) * 60 + (m ?? 0));
};
const iso = (ms: number) => new Date(ms).toISOString();

describe("the double's market clock (Istanbul time)", () => {
  it("reads the Istanbul day, minute and weekday of an instant", () => {
    expect(istanbulParts(at("2027-01-11", "13:40"))).toEqual({ day: "2027-01-11", min: 820, wd: 1 });
    expect(istanbulParts(Date.parse("2027-01-10T22:30:00Z"))).toEqual({ day: "2027-01-11", min: 90, wd: 1 });
  });

  it("BIST is open 10:00–18:10 with prices 15 minutes late, and closed at the edges", () => {
    const open = venueClock("bist", at("2027-01-11", "13:40"));
    expect(open.phase).toBe("open");
    expect(iso(open.asOfMs)).toBe(iso(at("2027-01-11", "13:25")));
    expect(iso(open.prevCloseMs)).toBe(iso(at("2027-01-08", "18:10")));
    // Right after the open the price cannot be older than the open itself.
    expect(iso(venueClock("bist", at("2027-01-11", "10:05")).asOfMs)).toBe(iso(at("2027-01-11", "10:00")));
    const before = venueClock("bist", at("2027-01-11", "09:59"));
    expect(before.phase).toBe("closed");
    expect(iso(before.asOfMs)).toBe(iso(at("2027-01-08", "18:10")));
    const after = venueClock("bist", at("2027-01-11", "18:10"));
    expect(after.phase).toBe("closed");
    expect(iso(after.asOfMs)).toBe(iso(at("2027-01-11", "18:10")));
  });

  it("BIST on a weekend and on a holiday shows the last day's close", () => {
    expect(iso(venueClock("bist", at("2027-01-10", "14:00")).asOfMs)).toBe(iso(at("2027-01-08", "18:10")));
    // 1 January 2027 is a holiday: the close is 31 December's.
    expect(iso(venueClock("bist", at("2027-01-01", "12:00")).asOfMs)).toBe(iso(at("2026-12-31", "18:10")));
  });

  it("the US market is before the open, open, after the close and closed on the Istanbul clock", () => {
    const pre = venueClock("abd", at("2027-01-11", "13:40"));
    expect(pre.phase).toBe("pre");
    expect(iso(pre.asOfMs)).toBe(iso(at("2027-01-09", "00:00")));
    const open = venueClock("abd", at("2027-01-11", "18:00"));
    expect(open.phase).toBe("open");
    expect(iso(open.prevCloseMs)).toBe(iso(at("2027-01-09", "00:00")));
    const post = venueClock("abd", at("2027-01-12", "01:12"));
    expect(post.phase).toBe("post");
    expect(iso(post.toMs)).toBe(iso(at("2027-01-12", "00:00")));
    expect(venueClock("abd", at("2027-01-12", "08:00")).phase).toBe("closed");
    expect(venueClock("abd", at("2027-01-10", "14:00")).phase).toBe("closed");
    // Saturday 01:00 is still after Friday's close.
    expect(venueClock("abd", at("2027-01-09", "01:00")).phase).toBe("post");
  });

  it("crypto never closes and FX closes at the weekend", () => {
    const c = venueClock("kripto", at("2027-01-10", "14:00") + 7_000);
    expect(c.phase).toBe("always");
    expect(c.asOfMs % 5_000).toBe(0);
    expect(c.asOfMs - c.prevCloseMs).toBe(86_400_000);
    expect(venueClock("doviz", at("2027-01-11", "13:40")).phase).toBe("open");
    const weekend = venueClock("doviz", at("2027-01-10", "14:00"));
    expect(weekend.phase).toBe("closed");
    expect(iso(weekend.asOfMs)).toBe(iso(at("2027-01-08", "23:59")));
  });

  it("knows the trading hours and the daily close of each venue", () => {
    expect(isTradingTime("bist", at("2027-01-11", "11:00"))).toBe(true);
    expect(isTradingTime("bist", at("2027-01-11", "19:00"))).toBe(false);
    expect(isTradingTime("abd", at("2027-01-11", "18:00"))).toBe(true);
    expect(isTradingTime("abd", at("2027-01-11", "11:00"))).toBe(false);
    expect(isTradingTime("kripto", at("2027-01-10", "03:00"))).toBe(true);
    expect(isTradingTime("doviz", at("2027-01-10", "03:00"))).toBe(false);
    expect(iso(dailyCloseMs("bist", "2027-01-08"))).toBe(iso(at("2027-01-08", "18:10")));
    expect(iso(dailyCloseMs("kripto", "2027-01-08"))).toBe(iso(at("2027-01-08", "03:00")));
    expect(iso(dailyCloseMs("abd", "2027-01-08"))).toBe(iso(at("2027-01-08", "23:59")));
    expect(hasDailyClose("bist", "2027-01-01")).toBe(false);
    expect(hasDailyClose("doviz", "2027-01-09")).toBe(false);
    expect(hasDailyClose("kripto", "2027-01-09")).toBe(true);
  });
});
