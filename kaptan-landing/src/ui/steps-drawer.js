// The header's "Altı adımda" drawer: the six steps one disclosure goes through, drawn as a 2 × 3
// comic storyboard — ink panels with gutters, each caption set below its panel. Static copy only:
// there is nothing to fill in, select or send. On its first open (motion welcome) the list becomes
// a small book turned page by page (page-turn/, grabfold loaded then); under reduced motion, or if
// the book cannot load, the list is what the reader gets.

import { SIX_STEPS } from '../data/six-steps.js';
import { h } from './dom.js';
import { createOverlay } from './overlay.js';
import { renderStoryboardArt } from './storyboard-art.js';
import { pick } from '../lib/locale.js';
import { canTurnPages } from './page-turn/book-steps.js';

const TITLE_ID = 'steps-drawer-title';
/** The one name of this drawer everywhere: header button, menu, sticky bar and the drawer's title. */
export const STEPS_LABEL = pick('Altı adımda', 'In six steps');

function buildHeader(onClose) {
  const closeButton = h('button', { type: 'button', class: 'overlay__close', 'aria-label': pick('Kapat', 'Close'), onClick: onClose }, '✕');
  const head = h('p', { class: 'steps-drawer__head' }, h('span', null, pick('Bir bildirimin yolu', 'A disclosure’s way')), h('span', null, pick('Altı kare', 'Six panels')));
  const title = h('h2', { class: 'steps-drawer__title', id: TITLE_ID }, STEPS_LABEL);
  return h('div', { class: 'steps-drawer__header' }, h('div', { class: 'steps-drawer__heading' }, head, title), closeButton);
}

/** One storyboard frame: the inked panel (number in its corner) with the caption under it. */
function buildStep(step) {
  const panel = h(
    'div',
    { class: 'steps-drawer__panel' },
    h('span', { class: 'steps-drawer__step-num', 'aria-hidden': 'true' }, String(Number(step.number))),
    renderStoryboardArt(step.art),
  );
  return h(
    'li',
    { class: 'steps-drawer__step' },
    panel,
    h('div', { class: 'steps-drawer__step-body' }, h('h3', { class: 'steps-drawer__step-title' }, step.title), h('p', { class: 'steps-drawer__step-text' }, step.text)),
  );
}

const loadBookUi = () => import('./page-turn/steps-book-ui.js');

/**
 * The book's lifecycle: built on an open where motion is welcome, taken down (the list back) on an
 * open under reduced motion. One load at a time; a failed load leaves the list.
 */
function createBookSwitch({ panel, list, loadUi, win }) {
  let book = null;
  let loading = null;
  return function sync() {
    if (!canTurnPages(win)) {
      book?.destroy();
      book = null;
      return;
    }
    if (book || loading) return;
    loading = loadUi()
      .then(({ enhanceStepsDrawer }) => {
        book = enhanceStepsDrawer({ panel, list, steps: SIX_STEPS, label: STEPS_LABEL });
      })
      .catch((error) => console.error('[kaptan] steps book failed to load', error))
      .finally(() => {
        loading = null;
      });
  };
}

/**
 * @param {{mount: Element, lockScroll?: Function, unlockScroll?: Function, loadUi?: Function, win?: Window }} options
 * `loadUi` loads the page-turn book (injectable for tests); `win` is read for reduced motion.
 */
export function createStepsDrawer({ mount, lockScroll, unlockScroll, loadUi = loadBookUi, win = typeof window === 'undefined' ? undefined : window }) {
  const overlay = createOverlay({ mount, id: 'steps-drawer', label: STEPS_LABEL, labelledBy: TITLE_ID, variant: 'drawer', lockScroll, unlockScroll });

  const lead = h(
    'p',
    { class: 'steps-drawer__lead' },
    pick('Tek bir bildirim, baştan sona bu altı adımdan geçer. Otomatik işlem yok.', 'A single disclosure goes through these six steps, start to finish. No automatic trading.'),
  );
  const steps = h('ol', { class: 'steps-drawer__steps', role: 'list' }, ...SIX_STEPS.map(buildStep));

  overlay.panel.appendChild(h('div', { class: 'steps-drawer__content' }, buildHeader(() => overlay.close()), lead, steps));
  const syncBook = createBookSwitch({ panel: overlay.panel, list: steps, loadUi, win });
  return {
    ...overlay,
    open(...args) {
      overlay.open(...args);
      syncBook();
    },
  };
}
