// Generated rasters that have words drawn into them come in two languages: `ajan-4` (Turkish) and
// `ajan-4-en` (English), written by scripts/build-kaptan-visuals.mjs from one drawing and the
// per-image text table in scripts/kaptan-visuals/texts.mjs. `localizedImage(base)` picks the
// English set on the English page. Images without drawn words (harita, pusula-01) have no twin.

import { LANG } from './locale.js';

/** Bases that have an English twin: the file is `<base>-en-<width>.<ext>`. */
export const EN_VARIANTS = Object.freeze(
  new Set([
    ...Array.from({ length: 8 }, (_, index) => `ajan-${index + 1}`),
    'ajan-1-detail',
    'ajan-6-detail',
    ...Array.from({ length: 4 }, (_, index) => `yolculuk-${index + 1}`),
    'og',
  ]),
);

/** Pure: the image base for a language ("ajan-4" → "ajan-4-en" in English, otherwise unchanged). */
export function localizedImageFor(lang, base) {
  return lang === 'en' && EN_VARIANTS.has(base) ? `${base}-en` : base;
}

/** The image base for this page's language. */
export function localizedImage(base) {
  return localizedImageFor(LANG, base);
}
