// Pure maths for the steps book (steps-book.js): which step a book position shows, the keys that
// turn it, what the live region says, and whether this browser gets a book at all. No DOM.

import { pickFor } from '../../lib/locale.js';

const TEXT_FIELD = 'input, textarea, select, [contenteditable="true"]';
const BACK_KEYS = new Set(['ArrowLeft', 'PageUp']);
const ON_KEYS = new Set(['ArrowRight', 'PageDown']);

/** The step index on show at a book `position`; `first` is the book's first position. */
export function stepAt(position, first) {
  return position - first;
}

/** The book position that shows step `index`. */
export function positionOf(index, first) {
  return index + first;
}

/** A whole step index inside a book of `total` steps (0 for anything unreadable). */
export function clampStep(index, total) {
  if (!Number.isFinite(index) || total < 1) return 0;
  return Math.min(total - 1, Math.max(0, Math.trunc(index)));
}

/** "Adım 3 / 6" / "Step 3 of 6" for the step at `index`. */
export function stepLabel(index, total, lang) {
  const n = index + 1;
  return pickFor(lang, `Adım ${n} / ${total}`, `Step ${n} of ${total}`);
}

/**
 * The step a key press turns to: ← / Page Up one back, → / Page Down one on, Home / End to either
 * end. Null when it goes nowhere (past an end, already there), for other keys, modified presses
 * and typing.
 */
export function keyTarget(event, index, total) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.target?.closest?.(TEXT_FIELD)) return null;
  let to = null;
  if (BACK_KEYS.has(event.key)) to = index - 1;
  else if (ON_KEYS.has(event.key)) to = index + 1;
  else if (event.key === 'Home') to = 0;
  else if (event.key === 'End') to = total - 1;
  if (to === null) return null;
  const clamped = clampStep(to, total);
  return clamped === index ? null : clamped;
}

/** A book needs layout observers and welcome motion; otherwise the plain list stays. */
export function canTurnPages(win) {
  if (!win || typeof win.matchMedia !== 'function' || typeof win.ResizeObserver !== 'function') return false;
  return !win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
