// Turns the steps drawer's storyboard list into a small book (lazy: steps-drawer.js imports this
// on the drawer's first open, never under reduced motion). The list stays in the DOM, hidden,
// and comes back if the book is taken down. Each page is a step — its inked plate, title and
// text — and its back is the same plate bled through the rice paper, mirrored and faint, as ink
// shows through a thin sheet when the leaf lifts.
//
// Reaching every step without a pointer: ← / → buttons named "Önceki adım" / "Sonraki adım",
// the arrow keys, Page Up/Down, Home and End anywhere in the drawer, and a polite live region that
// says "Adım 3 / 6: Açıkları ara" once the page has landed.

import { h } from '../dom.js';
import { renderStoryboardArt } from '../storyboard-art.js';
import { LANG, pick } from '../../lib/locale.js';
import { keyTarget, stepLabel } from './book-steps.js';
import { mountStepsBook } from './steps-book.js';

function buildPage(step, index, total) {
  const plate = h(
    'div',
    { class: 'steps-drawer__panel steps-book__plate' },
    h('span', { class: 'steps-drawer__step-num', 'aria-hidden': 'true' }, String(index + 1)),
    renderStoryboardArt(step.art),
  );
  return h(
    'article',
    { class: 'steps-book__page' },
    plate,
    h('h3', { class: 'steps-book__title' }, step.title),
    h('p', { class: 'steps-book__text' }, step.text),
    h('p', { class: 'steps-book__folio', 'aria-hidden': 'true' }, `${index + 1} / ${total}`),
  );
}

/** The back of a leaf: its plate showing through the paper, mirrored. */
function buildVerso(step) {
  return h('div', { class: 'steps-book__verso', 'aria-hidden': 'true' }, h('div', { class: 'steps-book__bleed' }, renderStoryboardArt(step.art)));
}

function turnButton(direction, onTurn) {
  const isPrev = direction < 0;
  return h(
    'button',
    {
      type: 'button',
      class: `steps-book__turn steps-book__turn--${isPrev ? 'prev' : 'next'}`,
      'aria-label': isPrev ? pick('Önceki adım', 'Previous step') : pick('Sonraki adım', 'Next step'),
      onClick: () => onTurn(direction),
    },
    h('span', { 'aria-hidden': 'true' }, isPrev ? '←' : '→'),
  );
}

function buildTicks(total) {
  return h('span', { class: 'folio-ticks steps-book__ticks', 'aria-hidden': 'true' }, ...Array.from({ length: total }, () => h('i')));
}

/**
 * @param {{ panel: HTMLElement, list: HTMLElement, steps: ReadonlyArray<{title: string, text: string, art: string}>, label: string }} options
 * `panel` is the drawer's dialog (it takes the keys), `list` the storyboard list the book replaces.
 * @returns {{ destroy: () => void }}
 */
export function enhanceStepsDrawer({ panel, list, steps, label }) {
  const total = steps.length;
  let book = null;
  const stage = h('div', { class: 'steps-book__stage' });
  const prev = turnButton(-1, (d) => turnBy(d));
  const next = turnButton(1, (d) => turnBy(d));
  const ticks = buildTicks(total);
  const countText = h('span', { class: 'steps-book__count-step' });
  const countTitle = h('span', { class: 'visually-hidden' });
  const count = h('p', { class: 'steps-book__count', 'aria-live': 'polite', 'aria-atomic': 'true' }, countText, countTitle);
  const controls = h('div', { class: 'steps-book__controls' }, prev, h('div', { class: 'steps-book__where' }, ticks, count), next);
  const shell = h('div', { class: 'steps-book' }, stage, controls);

  function show(index) {
    countText.textContent = stepLabel(index, total, LANG);
    countTitle.textContent = `: ${steps[index].title}`;
    [...ticks.children].forEach((tick, i) => {
      tick.className = i < index ? 'is-done' : i === index ? 'is-current is-done' : '';
    });
    const focused = document.activeElement;
    prev.disabled = index === 0;
    next.disabled = index === total - 1;
    // the end of the book: the focused button went disabled, hand the focus to the other one
    if (focused instanceof HTMLButtonElement && focused.disabled && controls.contains(focused)) {
      (prev.disabled ? next : prev).focus({ preventScroll: true });
    }
  }

  function turnBy(direction) {
    if (book) void book.turnTo(book.index() + direction);
  }

  const onKey = (event) => {
    if (!book || event.defaultPrevented) return;
    const to = keyTarget(event, book.index(), total);
    if (to === null) return;
    event.preventDefault();
    void book.turnTo(to);
  };

  list.after(shell);
  try {
    book = mountStepsBook({
      host: stage,
      total,
      label,
      renderPage: (i) => buildPage(steps[i], i, total),
      renderVerso: (i) => buildVerso(steps[i]),
      onChange: show,
    });
  } catch (error) {
    shell.remove(); // the list stays as it was
    throw error;
  }
  list.hidden = true;
  show(book.index());
  panel.addEventListener('keydown', onKey);

  return {
    destroy() {
      panel.removeEventListener('keydown', onKey);
      book?.destroy();
      book = null;
      shell.remove();
      list.hidden = false;
    },
  };
}
