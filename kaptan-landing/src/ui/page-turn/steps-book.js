// The steps drawer's little book: one step per page, turned by hand with grabfold's DOM fold (a
// flat leaf clipped along the crease, the bend carried by shading: no WebGL, so the page's one
// WebGL context stays with the sea). Loaded only when the drawer first opens (steps-drawer.js);
// this module is the glue, the maths is in book-steps.js.
//
// grabfold's own keys are off: the drawer handles ← → Page Up/Down Home End wherever the focus is
// in it, and its buttons and live region carry the screen-reader path.

import { Grabfold } from 'grabfold';
import { clampStep, positionOf, stepAt } from './book-steps.js';

// A page is a plate over two lines of caption: a little taller than wide.
const PAGE_RATIO = 0.74;
const TURN_MS = 720;

/**
 * @param {{
 *   host: HTMLElement, total: number, label: string,
 *   renderPage: (index: number) => Node, renderVerso: (index: number) => Node,
 *   onChange: (index: number) => void,
 * }} options `renderPage` paints a step's page; `renderVerso` the back that passes by on the fold.
 * @returns {{ index: () => number, turnTo: (index: number) => Promise<boolean>, destroy: () => void }}
 */
export function mountStepsBook({ host, total, label, renderPage, renderVerso, onChange }) {
  const book = new Grabfold(host, {
    sheets: total,
    covers: 'none',
    layout: 'single',
    fit: 'contain',
    pageRatio: PAGE_RATIO,
    duration: TURN_MS,
    keyboard: false,
    grabBlock: false,
    thickness: 6,
    shadow: 0.36,
    gutter: 0.18,
    lift: 30,
    label,
    render(slot, page) {
      if (page.kind === 'front') slot.append(renderPage(page.sheet));
      else if (page.kind === 'back') slot.append(renderVerso(page.sheet));
    },
  });
  const first = () => book.bounds.first;
  const index = () => clampStep(stepAt(book.position, first()), total);
  const off = book.on('change', () => onChange(index()));

  return {
    index,
    turnTo: (to) => book.turnTo(positionOf(clampStep(to, total), first())),
    destroy() {
      off();
      book.destroy();
    },
  };
}
