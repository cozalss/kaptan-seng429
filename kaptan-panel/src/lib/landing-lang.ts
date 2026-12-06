/**
 * Which language the public landing opens in. "/" is Turkish, "/en/" English (both built from
 * ../kaptan-landing). A visitor from outside Turkey who has not chosen a language is sent to the
 * English page; the language switch on either page sets LANG_COOKIE, and that choice wins from then on.
 * The country comes from Vercel's `x-vercel-ip-country` header (absent in development: no redirect).
 */
export const LANG_COOKIE = "kaptan-lang";

const HOME_COUNTRY = "TR";
const CHOSEN = new Set(["tr", "en"]);
/** Crawlers and link-preview fetchers keep the Turkish page, so search results and shared links stay stable. */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|whatsapp|telegram|discord|skype|pinterest/i;

export interface LandingVisit {
  readonly pathname: string;
  /** ISO 3166-1 alpha-2 country from the edge, or null when unknown. */
  readonly country: string | null;
  /** The value of LANG_COOKIE, if any. */
  readonly cookie: string | undefined;
  readonly userAgent: string;
}

/** Pure: should this request for the landing be redirected to /en/? */
export function wantsEnglishLanding(visit: LandingVisit): boolean {
  if (visit.pathname !== "/") return false;
  if (visit.cookie !== undefined && CHOSEN.has(visit.cookie)) return false;
  if (BOT.test(visit.userAgent)) return false;
  const country = (visit.country ?? "").toUpperCase();
  // "XX" / "T1" are Cloudflare-style unknown / Tor placeholders; only a real two-letter code counts
  if (!/^[A-Z]{2}$/.test(country) || country === "XX") return false;
  return country !== HOME_COUNTRY;
}
