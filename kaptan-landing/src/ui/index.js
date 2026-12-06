// Wires up every overlay, then delegates clicks from the header, the menu and the agent cards via
// `document`, so this works even if the cards are rendered after initKaptanUI() runs.

import './overlay-base.css';
import './steps-drawer.css';
import './service-modal.css';
import './menu-drawer.css';
import './modals.css';
import { AGENTS } from '../data/agents.js';
import { createAboutModal } from './about-modal.js';
import { createStepsDrawer } from './steps-drawer.js';
import { createLegalModal } from './legal-modal.js';
import { createMenuDrawer } from './menu-drawer.js';
import { createServiceModal } from './service-modal.js';

// `open-booking` / `book-now` are the salon-era names of the header CTA; they still open the steps
// drawer so an older trigger (e.g. the hero while it is being rebuilt) never dead-ends.
const STEPS_ACTIONS = new Set(['open-steps', 'open-booking', 'book-now']);

function createOverlays({ mount, agents, site, lockScroll, unlockScroll, scrollTo, openProduct }) {
  const aboutModal = createAboutModal({ mount, site, lockScroll, unlockScroll, scrollTo });
  const legalModal = createLegalModal({ mount, lockScroll, unlockScroll });
  const stepsDrawer = createStepsDrawer({ mount, lockScroll, unlockScroll });
  const menuDrawer = createMenuDrawer({ mount, site, lockScroll, unlockScroll, scrollTo, openSteps: () => stepsDrawer.open(), openProduct });
  const agentModal = createServiceModal({ mount, agents, lockScroll, unlockScroll, scrollTo });
  return { aboutModal, legalModal, stepsDrawer, menuDrawer, agentModal };
}

// An overlay opened from inside another overlay's panel stacks on top instead of closing its parent.
function stackOptionsFor(actionEl) {
  return actionEl.closest('.overlay__panel') ? { stack: true } : undefined;
}

/** Maps a `data-action` to the overlay it opens (null for unknown actions). */
export function overlayForAction(action, { menuDrawer, stepsDrawer, aboutModal, legalModal }) {
  if (action === 'open-menu') return menuDrawer;
  if (STEPS_ACTIONS.has(action)) return stepsDrawer;
  if (action === 'open-about') return aboutModal;
  if (action === 'open-legal') return legalModal;
  return null;
}

/**
 * @param {{
 *   agents?: ReadonlyArray<object>, site: object,
 *   lockScroll?: Function, unlockScroll?: Function, scrollTo?: Function,
 * }} options
 * @returns {{destroy: () => void}}
 */
export function initKaptanUI({ agents = AGENTS, site, lockScroll = () => {}, unlockScroll = () => {}, scrollTo = () => {} }) {
  const mount = document.getElementById('overlays');
  const overlays = createOverlays({ mount, agents, site, lockScroll, unlockScroll, scrollTo, openProduct: (trigger) => openProduct(trigger) });

  // The product view loads on the first click (its screenshots and code stay off the first paint).
  let productModal = null;
  function loadProductModal() {
    productModal ??= import('./product-modal.js').then(async ({ createProductModal, loadCaptures }) =>
      createProductModal({ mount, captures: await loadCaptures(), lockScroll, unlockScroll }),
    );
    return productModal;
  }
  async function openProduct(trigger) {
    (await loadProductModal()).open(trigger, trigger && stackOptionsFor(trigger));
  }

  function handleClick(event) {
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.dataset.action === 'open-product') {
        openProduct(actionEl);
        return;
      }
      overlayForAction(actionEl.dataset.action, overlays)?.open(actionEl, stackOptionsFor(actionEl));
      return;
    }
    const agentEl = event.target.closest('[data-service-id]');
    if (agentEl) overlays.agentModal.open(agentEl.dataset.serviceId, agentEl);
  }

  document.addEventListener('click', handleClick);

  return {
    destroy() {
      document.removeEventListener('click', handleClick);
      overlays.agentModal.destroy();
    },
  };
}
