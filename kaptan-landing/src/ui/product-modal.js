// "Ürünü içeriden gör": the real panel in two inked comic panels (the day's first proposal and its
// "Why?" page), each with a numbered caption and an honest note that the data is a test recording.
// Opened from the colophon and the Contents drawer; loaded lazily on the first click (ui/index.js).

import { h } from './dom.js';
import { PRODUCT_CALLOUTS } from './product-callouts.js';
import { createOverlay } from './overlay.js';
import { pick } from '../lib/locale.js';
import { GENERATED_DIR, IMAGE_FORMATS } from '../lib/responsive-images.js';

const TITLE_ID = 'product-modal-title';
const WIDTHS = Object.freeze([800, 1400]);
const FALLBACK_SIZE = Object.freeze({ width: 1400, height: 900 });
// panel-captures.json lists each variant ("panel-oneri-1400"); the 1400 one is the <img> fallback.

export const PRODUCT_LABEL = pick('Ürünü içeriden gör', 'See the product from inside');

/** The two screens, in reading order. Facts only from the brief and the screenshots. */
export const PRODUCT_SHOTS = Object.freeze(
  [
    {
      name: 'panel-oneri',
      caption: pick(
        'Tek cümle, tutar, Onayla / Geç aynı kartta.',
        'One sentence, the amount, Approve / Skip on the same card.',
      ),
      alt: pick(
        'Panelin günlük ilk öneri kartı: tek cümlelik öneri, tutar ve Onayla ile Geç düğmeleri.',
        'The panel’s first proposal card of the day: a one-sentence proposal, the amount, and Approve and Skip buttons. The panel is in Turkish.',
      ),
    },
    {
      name: 'panel-neden',
      caption: pick(
        'Neden: şirketin kendi sözleri, kuralın eşiği ve benzer geçmiş olaylarda ne olduğu.',
        'Why: the company’s own words, the rule’s threshold and what happened in similar cases.',
      ),
      alt: pick(
        'Panelin “Neden?” sayfası: şirketin bildirimi, kuralın eşiği ve benzer geçmiş olaylar.',
        'The panel’s “Why?” page: the company’s disclosure, the rule’s threshold and similar past cases. The panel is in Turkish.',
      ),
    },
  ].map((shot) => Object.freeze(shot)),
);

const LANGUAGE_NOTE = pick('', 'The panel is in Turkish.');
const HONEST_NOTE = pick(
  'Test verisiyle arayüz kaydı; ekrandaki şirket ve rakamlar kurgusaldır.',
  'Recorded with test data; the company and figures on screen are fictional.',
);

/** width/height per shot from panel-captures.json; any shape problem falls back to a fixed ratio. */
export function sizeOf(captures, name) {
  const entry = Array.isArray(captures) ? captures.find((item) => item?.name === `${name}-${WIDTHS[1]}`) : captures?.[name];
  const width = Number(entry?.width);
  const height = Number(entry?.height);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? { width, height } : FALLBACK_SIZE;
}

/** Fetches the capture sizes; never rejects (the modal still works with the fallback ratio). */
export async function loadCaptures(fetcher = globalThis.fetch) {
  try {
    const response = await fetcher(`${GENERATED_DIR}/panel-captures.json`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

function createPicture(shot, size) {
  const srcset = (ext) => WIDTHS.map((w) => `${GENERATED_DIR}/${shot.name}-${w}.${ext} ${w}w`).join(', ');
  const sources = IMAGE_FORMATS.slice(0, -1).map(({ ext, type }) => h('source', { type, srcset: srcset(ext), sizes: '(min-width: 900px) 740px, 720px' }));
  const img = h('img', {
    class: 'product-modal__img',
    src: `${GENERATED_DIR}/${shot.name}-1400.jpg`,
    srcset: srcset('jpg'),
    sizes: '(min-width: 900px) 740px, 720px',
    width: size.width,
    height: size.height,
    alt: shot.alt,
    loading: 'lazy',
    decoding: 'async',
  });
  return h('picture', null, ...sources, img);
}

/**
 * @param {{mount: Element, captures?: unknown, lockScroll?: Function, unlockScroll?: Function}} options
 */
export function createProductModal({ mount, captures = null, lockScroll, unlockScroll }) {
  const overlay = createOverlay({ mount, id: 'product-modal', label: PRODUCT_LABEL, labelledBy: TITLE_ID, variant: 'modal', lockScroll, unlockScroll });

  const closeButton = h(
    'button',
    { type: 'button', class: 'overlay__close', 'aria-label': pick('Ürün penceresini kapat', 'Close the product view'), onClick: () => overlay.close() },
    '✕',
  );
  const header = h('div', { class: 'product-modal__header' }, h('h2', { class: 'product-modal__title', id: TITLE_ID }, PRODUCT_LABEL), closeButton);

  const figures = PRODUCT_SHOTS.map((shot) => {
    const callouts = PRODUCT_CALLOUTS[shot.name] ?? [];
    const pins = callouts.map((c, i) =>
      h('span', { class: 'product-modal__pin', 'aria-hidden': 'true', style: `left:${c.x}%;top:${c.y}%` }, String(i + 1)),
    );
    const list = h(
      'ol',
      { class: 'product-modal__callouts' },
      ...callouts.map((c, i) => h('li', null, h('span', { class: 'product-modal__num', 'aria-hidden': 'true' }, String(i + 1)), h('span', null, c.text))),
    );
    return h(
      'figure',
      { class: 'product-modal__shot' },
      h('div', { class: 'product-modal__frame' }, h('div', { class: 'product-modal__stage' }, createPicture(shot, sizeOf(captures, shot.name)), ...pins)),
      h('figcaption', { class: 'product-modal__caption' }, h('p', { class: 'product-modal__lead' }, shot.caption), list),
    );
  });

  const langNote = LANGUAGE_NOTE ? h('p', { class: 'product-modal__lang' }, LANGUAGE_NOTE) : null;
  const note = h('p', { class: 'product-modal__note' }, HONEST_NOTE);
  const hint = h('p', { class: 'product-modal__scrollhint' }, pick('Telefonda: görüntüyü yana kaydır.', 'On a phone: scroll the picture sideways.'));
  overlay.panel.appendChild(h('div', { class: 'product-modal__content' }, header, ...[langNote, note, hint, ...figures].filter(Boolean)));
  return overlay;
}
