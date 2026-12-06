import { describe, expect, it } from "vitest";
import { LANG_COOKIE, wantsEnglishLanding } from "./landing-lang";

const base = { pathname: "/", country: "DE", cookie: undefined, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130" };

describe("wantsEnglishLanding", () => {
  it("sends a visitor from outside Turkey who opens the root to the English page", () => {
    expect(wantsEnglishLanding(base)).toBe(true);
    expect(wantsEnglishLanding({ ...base, country: "US" })).toBe(true);
  });

  it("keeps visitors from Turkey on the Turkish page, whatever the letter case", () => {
    expect(wantsEnglishLanding({ ...base, country: "TR" })).toBe(false);
    expect(wantsEnglishLanding({ ...base, country: "tr" })).toBe(false);
  });

  it("does nothing when the country is unknown (local development, a proxy without the header)", () => {
    expect(wantsEnglishLanding({ ...base, country: null })).toBe(false);
    expect(wantsEnglishLanding({ ...base, country: "" })).toBe(false);
    expect(wantsEnglishLanding({ ...base, country: "XX" })).toBe(false);
  });

  it("respects a language the visitor chose with the switch", () => {
    expect(wantsEnglishLanding({ ...base, cookie: "tr" })).toBe(false);
    expect(wantsEnglishLanding({ ...base, cookie: "en" })).toBe(false);
  });

  it("ignores a cookie value it does not know", () => {
    expect(wantsEnglishLanding({ ...base, cookie: "garbage" })).toBe(true);
  });

  it("only ever redirects the root, never the English page or the panel", () => {
    expect(wantsEnglishLanding({ ...base, pathname: "/en/" })).toBe(false);
    expect(wantsEnglishLanding({ ...base, pathname: "/login" })).toBe(false);
  });

  it("leaves search crawlers and link-preview bots on the Turkish page", () => {
    for (const userAgent of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "facebookexternalhit/1.1", "Twitterbot/1.0", "LinkedInBot/1.0", "WhatsApp/2.23", "Slackbot-LinkExpanding 1.0"]) {
      expect(wantsEnglishLanding({ ...base, userAgent })).toBe(false);
    }
  });

  it("names the cookie the language switch sets", () => {
    expect(LANG_COOKIE).toBe("kaptan-lang");
  });
});
