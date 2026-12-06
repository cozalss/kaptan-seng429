// "İçindekiler": the header's table of contents, set as the contents page of the book — each
// chapter's title in Bodoni, a dotted leader, its chapter label on the right — then an ink button
// on to the six steps and the meta line.

import { h } from './dom.js';
import { createOverlay } from './overlay.js';
import { STEPS_LABEL } from './steps-drawer.js';
import { pick } from '../lib/locale.js';

const TITLE_ID = 'menu-drawer-title';
const CONTENTS = pick('İçindekiler', 'Contents');
/** The colophon's label: its contents line names only the title. */
const END_LABEL = pick('Son', 'End');

/** The book's chapters in reading order (labels match the running heads). */
export const SECTION_LINKS = Object.freeze(
  [
    { label: pick('Bölüm 1', 'Chapter 1'), title: pick('Fırtına', 'Storm'), target: '#hero' },
    { label: pick('Bölüm 2', 'Chapter 2'), title: pick('Tayfa', 'Crew'), target: '#ajanlar' },
    { label: pick('Bölüm 3', 'Chapter 3'), title: pick('Seyir Kuralları', 'Sailing Rules'), target: '#olaylar' },
    { label: pick('Ara', 'Interlude'), title: pick('350’den 1’e', 'From 350 to 1'), target: '#pusula', kind: 'interlude' },
    { label: pick('Bölüm 4', 'Chapter 4'), title: pick('Rota', 'Course'), target: '#yolculuk' },
    { label: END_LABEL, title: pick('Künye', 'Colophon'), target: '#kolofon' },
  ].map((entry) => Object.freeze(entry)),
);

/** What a contents line announces: "Bölüm 2 · Tayfa" (the colophon is just "Künye"). */
export function entryName({ label, title }) {
  return label === END_LABEL ? title : `${label} · ${title}`;
}

function createEntry(entry, onActivate) {
  const link = h(
    'button',
    { type: 'button', class: 'menu-drawer__link', 'aria-label': entryName(entry) },
    h('span', { class: 'menu-drawer__entry-title' }, entry.title),
    h('span', { class: 'menu-drawer__leader', 'aria-hidden': 'true' }),
    h('span', { class: 'menu-drawer__entry-label' }, entry.label),
  );
  link.addEventListener('click', onActivate);
  return h('li', { 'data-kind': entry.kind ?? 'chapter' }, link);
}

/**
 * @param {{mount: Element, site: object, lockScroll?: Function, unlockScroll?: Function, scrollTo: Function, openSteps: Function}} options
 */
export function createMenuDrawer({ mount, site, lockScroll, unlockScroll, scrollTo, openSteps, openProduct }) {
  const overlay = createOverlay({ mount, id: 'menu-drawer', label: CONTENTS, labelledBy: TITLE_ID, variant: 'drawer', lockScroll, unlockScroll });

  const closeButton = h(
    'button',
    { type: 'button', class: 'overlay__close', 'aria-label': pick('İçindekileri kapat', 'Close contents'), onClick: () => overlay.close() },
    '✕'
  );
  const logo = h('svg', { class: 'menu-drawer__logo', 'aria-hidden': 'true' }, h('use', { href: '#kaptan-logo' }));
  const header = h('div', { class: 'menu-drawer__header' }, logo, closeButton);
  const title = h('h2', { class: 'menu-drawer__title', id: TITLE_ID }, CONTENTS);

  const entries = SECTION_LINKS.map((entry) =>
    createEntry(entry, () => {
      overlay.close();
      scrollTo(entry.target);
    })
  );
  // The product view is not a chapter: the last line of the contents, opened from the drawer.
  if (openProduct) {
    const productEntry = { label: pick('Ürün', 'Product'), title: pick('Ürünü içeriden gör', 'See the product from inside') };
    entries.push(createEntry(productEntry, () => {
      overlay.close();
      openProduct();
    }));
  }
  const nav = h('ol', { class: 'menu-drawer__links', role: 'list' }, ...entries);

  const ctaButton = h(
    'button',
    { type: 'button', class: 'pill menu-drawer__cta' },
    h('span', { class: 'pill__label' }, STEPS_LABEL),
    h('span', { class: 'pill__chip', 'aria-hidden': 'true' }),
  );
  ctaButton.addEventListener('click', () => {
    overlay.close();
    openSteps();
  });

  const footer = h(
    'div',
    { class: 'menu-drawer__footer' },
    ctaButton,
    h('p', { class: 'menu-drawer__meta' }, `${site.name} · © 2026`),
  );

  overlay.panel.appendChild(h('div', { class: 'menu-drawer__content' }, header, title, nav, footer));

  return overlay;
}
