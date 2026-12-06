// The language switch in the header (EN on the Turkish page, TR on the English one): taking it stores
// the choice in a cookie. The server sends a first-time visitor from outside Turkey to /en/ (see
// kaptan-panel/src/lib/landing-lang.ts); once the cookie says tr or en it never redirects again.

export const LANG_COOKIE = 'kaptan-lang';
const ONE_YEAR_S = 60 * 60 * 24 * 365;

/** @param {'tr' | 'en'} lang @returns {string} a `document.cookie` assignment */
export function langChoiceCookie(lang) {
  return `${LANG_COOKIE}=${lang}; path=/; max-age=${ONE_YEAR_S}; SameSite=Lax`;
}

/**
 * @param {{doc?: Document}} [options]
 * @returns {{destroy: () => void}}
 */
export function initLangSwitch({ doc = document } = {}) {
  const link = doc.querySelector('.nav-link--lang');
  if (!link) return { destroy() {} };
  const remember = () => {
    doc.cookie = langChoiceCookie(link.getAttribute('hreflang') === 'en' ? 'en' : 'tr');
  };
  link.addEventListener('click', remember);
  return { destroy: () => link.removeEventListener('click', remember) };
}
