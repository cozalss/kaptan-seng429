import { describe, expect, it } from "vitest";
import type { MarketQuote } from "@/lib/domain/markets";
import { isLive, marketClock, marketTimeLabel, shortMarketClock, rowTimeNote, sectionAsOf, sectionPhase, venueOf, VENUE_NAME } from "./time";

/** Istanbul wall clock → ISO ("2027-01-11 13:40" is 10:40Z). */
const ist = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), (h ?? 0) - 3, m ?? 0)).toISOString();
};
const NOW = Date.parse(ist("2027-01-11", "13:40")); // a Monday

describe("the time of a price, in words", () => {
  it("today is just the clock", () => {
    expect(marketClock(ist("2027-01-11", "13:25"), NOW)).toBe("13:25");
  });

  it("yesterday and the nights after midnight read the way people say them", () => {
    expect(marketClock(ist("2027-01-10", "18:10"), NOW)).toBe("dün 18:10");
    expect(marketClock(ist("2027-01-11", "01:12"), NOW)).toBe("dün gece 01:12");
    // In the small hours themselves, a time from the same night is just the clock.
    expect(marketClock(ist("2027-01-11", "01:12"), Date.parse(ist("2027-01-11", "02:00")))).toBe("01:12");
  });

  it("earlier this week by the day's name, older by the date", () => {
    expect(marketClock(ist("2027-01-08", "18:10"), NOW)).toBe("Cuma 18:10");
    expect(marketClock(ist("2027-01-09", "00:00"), NOW)).toBe("Cuma gecesi 00:00");
    expect(marketClock(ist("2026-12-31", "18:10"), NOW)).toBe("31 Ara 18:10");
  });

  it("a time a little ahead of the clock (a skewed computer) still reads as today", () => {
    expect(marketClock(ist("2027-01-11", "13:41"), NOW)).toBe("13:41");
  });
});

describe("the short time of a gauge", () => {
  it("keeps the clock for today and only the day otherwise", () => {
    expect(shortMarketClock(ist("2027-01-11", "13:25"), NOW)).toBe("13:25");
    expect(shortMarketClock(ist("2027-01-10", "18:10"), NOW)).toBe("dün");
    expect(shortMarketClock(ist("2027-01-11", "01:12"), NOW)).toBe("dün");
    expect(shortMarketClock(ist("2027-01-09", "00:00"), NOW)).toBe("cuma");
    expect(shortMarketClock(ist("2027-01-08", "18:10"), NOW)).toBe("cuma");
    expect(shortMarketClock(ist("2026-12-31", "18:10"), NOW)).toBe("31 Ara");
  });
});

describe("the section line of a market", () => {
  it("open, always open, before the open, after the close and closed", () => {
    expect(marketTimeLabel("open", ist("2027-01-11", "13:25"), NOW)).toEqual({ tone: "open", word: "Açık", clock: "13:25", text: "Açık · 13:25" });
    expect(marketTimeLabel("always", ist("2027-01-11", "13:40"), NOW).text).toBe("7/24 açık · 13:40");
    expect(marketTimeLabel("pre", ist("2027-01-09", "00:00"), NOW)).toMatchObject({ tone: "edge", text: "Açılmadan önce · Cuma gecesi 00:00" });
    expect(marketTimeLabel("post", ist("2027-01-11", "01:12"), NOW).text).toBe("Kapandıktan sonra · dün gece 01:12");
    expect(marketTimeLabel("closed", ist("2027-01-08", "18:10"), NOW)).toMatchObject({ tone: "closed", text: "Kapalı · Cuma 18:10" });
    expect(marketTimeLabel("closed", null, NOW)).toEqual({ tone: "closed", word: "Kapalı", clock: null, text: "Kapalı" });
  });

  it("the section's time is the newest price; its state the liveliest one", () => {
    const q = (as_of: string | null, market_state: MarketQuote["market_state"]) => ({ as_of, market_state });
    expect(sectionAsOf([q(ist("2027-01-11", "13:20"), "open"), q(null, "open"), q(ist("2027-01-11", "13:25"), "open")])).toBe(ist("2027-01-11", "13:25"));
    expect(sectionAsOf([q(null, "closed")])).toBeNull();
    expect(sectionPhase([q(null, "closed"), q(null, "pre")])).toBe("pre");
    expect(sectionPhase([q(null, "closed"), q(null, "open"), q(null, "always")])).toBe("always");
    expect(sectionPhase([])).toBe("closed");
  });

  it("a row shows its own time only when it is more than 5 minutes off the section's", () => {
    const section = ist("2027-01-11", "13:25");
    expect(rowTimeNote(ist("2027-01-11", "13:21"), section, NOW)).toBeNull();
    expect(rowTimeNote(ist("2027-01-11", "12:02"), section, NOW)).toBe("12:02");
    expect(rowTimeNote(ist("2027-01-08", "18:10"), section, NOW)).toBe("Cuma 18:10");
    expect(rowTimeNote(null, section, NOW)).toBeNull();
    expect(rowTimeNote(section, null, NOW)).toBeNull();
  });
});

describe("where an instrument trades", () => {
  it("an index trades where its shares do", () => {
    expect(venueOf({ segment: "endeks", code: "XU030" })).toBe("bist");
    expect(venueOf({ segment: "endeks", code: "SPX" })).toBe("abd");
    expect(venueOf({ segment: "kripto", code: "BTC" })).toBe("kripto");
    expect(VENUE_NAME.doviz).toBe("Döviz ve altın");
  });

  it("only crypto, US and FX prices under a minute old count as live; BIST never does", () => {
    const fresh = { as_of: new Date(NOW - 20_000).toISOString(), market_state: "always" as const };
    expect(isLive({ segment: "kripto", code: "BTC", ...fresh }, NOW)).toBe(true);
    expect(isLive({ segment: "kripto", code: "BTC", ...fresh, as_of: new Date(NOW - 90_000).toISOString() }, NOW)).toBe(false);
    expect(isLive({ segment: "bist", code: "KRGCL", ...fresh, market_state: "open" }, NOW)).toBe(false);
    expect(isLive({ segment: "endeks", code: "XU100", ...fresh, market_state: "open" }, NOW)).toBe(false);
    expect(isLive({ segment: "abd", code: "FRZR", ...fresh, market_state: "pre" }, NOW)).toBe(false);
    expect(isLive({ segment: "doviz", code: "USDTRY", ...fresh, as_of: null, market_state: "open" }, NOW)).toBe(false);
  });
});
