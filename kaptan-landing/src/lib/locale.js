// The page's language, read once from <html lang>: "/" is Turkish (index.html), "/en/" is English
// (en/index.html). Every string a script writes goes through `pick(tr, en)`, so the two pages share
// one codebase. Outside a browser, and for any lang but "en", the Turkish text stands.

export const SUPPORTED = Object.freeze(['tr', 'en']);

/** Pure: the supported language for an html lang attribute ("en", "en-GB" → "en"; anything else → "tr"). */
export function langFrom(attr) {
  return String(attr ?? '').toLowerCase().split('-')[0] === 'en' ? 'en' : 'tr';
}

export const LANG = langFrom(typeof document === 'undefined' ? '' : document.documentElement.lang);

/** The BCP 47 tag for number formatting and case mapping. */
export const LOCALE_TAG = LANG === 'en' ? 'en-US' : 'tr-TR';

/** Pure for a given lang: the Turkish or English text. */
export function pickFor(lang, tr, en) {
  return lang === 'en' ? en : tr;
}

/** The text for this page's language. */
export function pick(tr, en) {
  return pickFor(LANG, tr, en);
}
