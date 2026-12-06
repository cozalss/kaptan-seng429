// The "Yasal uyarı" modal (footer): what this page is and is not — not affiliated
// with KAP / Borsa İstanbul / SPK, no signals shared, no personal data.

import { h } from './dom.js';
import { createOverlay } from './overlay.js';
import { pick } from '../lib/locale.js';

const TITLE_ID = 'legal-modal-title';

export const LEGAL_SECTIONS = Object.freeze([
  {
    heading: pick('Bağlantı yok', 'No affiliation'),
    body: pick(
      'KAPtan; Kamuyu Aydınlatma Platformu (KAP), Borsa İstanbul ve Sermaye Piyasası Kurulu (SPK) ile bağlantılı değildir, onlar tarafından onaylanmamıştır.',
      'KAPtan is not affiliated with or endorsed by the Public Disclosure Platform (KAP), Borsa Istanbul or the Capital Markets Board of Turkey (SPK).',
    ),
  },
  {
    heading: pick('Önerilerin sende kalır', 'Your proposals stay with you'),
    body: pick(
      'KAPtan’ın sana getirdiği öneriler bu sitede ya da başka bir yerde paylaşılmaz.',
      'The proposals KAPtan brings you are not shared on this site or anywhere else.',
    ),
  },
  {
    heading: pick('Kişisel veri', 'Personal data'),
    body: pick(
      'Bu site form, bülten ya da izleme aracı içermez ve kişisel veri toplamaz.',
      'This site has no forms, newsletter or tracking tools, and collects no personal data.',
    ),
  },
].map((section) => Object.freeze(section)));

/**
 * @param {{mount: Element, lockScroll?: Function, unlockScroll?: Function}} options
 */
export function createLegalModal({ mount, lockScroll, unlockScroll }) {
  const overlay = createOverlay({ mount, id: 'legal-modal', label: pick('Yasal uyarı', 'Legal notice'), labelledBy: TITLE_ID, variant: 'modal', lockScroll, unlockScroll });

  const closeButton = h(
    'button',
    { type: 'button', class: 'overlay__close', 'aria-label': pick('Yasal uyarıyı kapat', 'Close legal notice'), onClick: () => overlay.close() },
    '✕'
  );
  const title = h('h2', { class: 'legal-modal__title', id: TITLE_ID }, pick('Yasal uyarı', 'Legal notice'));
  const header = h('div', { class: 'legal-modal__header' }, title, closeButton);

  const sections = LEGAL_SECTIONS.map(({ heading, body }) =>
    h('section', { class: 'legal-modal__section' }, h('h3', { class: 'legal-modal__heading' }, heading), h('p', null, body))
  );

  overlay.panel.appendChild(h('div', { class: 'legal-modal__content' }, header, ...sections));

  return overlay;
}
