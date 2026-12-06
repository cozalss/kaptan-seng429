import { describe, expect, test } from 'vitest';
import { canTurnPages, clampStep, keyTarget, positionOf, stepAt, stepLabel } from './book-steps.js';

// A single-page book without covers opens at position -1 on its first sheet's front.
const FIRST = -1;

describe('stepAt / positionOf', () => {
  test('maps the book position to the step on show and back', () => {
    expect(stepAt(-1, FIRST)).toBe(0);
    expect(stepAt(4, FIRST)).toBe(5);
    expect(positionOf(0, FIRST)).toBe(-1);
    expect(positionOf(5, FIRST)).toBe(4);
    for (let i = 0; i < 6; i += 1) expect(stepAt(positionOf(i, FIRST), FIRST)).toBe(i);
  });
});

describe('clampStep', () => {
  test('keeps an index inside the book, whole', () => {
    expect(clampStep(-3, 6)).toBe(0);
    expect(clampStep(9, 6)).toBe(5);
    expect(clampStep(2.7, 6)).toBe(2);
    expect(clampStep(Number.NaN, 6)).toBe(0);
    expect(clampStep(3, 0)).toBe(0);
  });
});

describe('stepLabel', () => {
  test('says which step is open, in either language', () => {
    expect(stepLabel(2, 6, 'tr')).toBe('Adım 3 / 6');
    expect(stepLabel(2, 6, 'en')).toBe('Step 3 of 6');
    expect(stepLabel(0, 6, 'tr')).toBe('Adım 1 / 6');
  });
});

describe('keyTarget', () => {
  const key = (k, extra = {}) => ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: document.body, ...extra });

  test('arrows and Page Up/Down step one page, Home/End go to either end', () => {
    expect(keyTarget(key('ArrowRight'), 2, 6)).toBe(3);
    expect(keyTarget(key('PageDown'), 2, 6)).toBe(3);
    expect(keyTarget(key('ArrowLeft'), 2, 6)).toBe(1);
    expect(keyTarget(key('PageUp'), 2, 6)).toBe(1);
    expect(keyTarget(key('Home'), 4, 6)).toBe(0);
    expect(keyTarget(key('End'), 1, 6)).toBe(5);
  });

  test('null when the key would go nowhere: past either end or already there', () => {
    expect(keyTarget(key('ArrowLeft'), 0, 6)).toBeNull();
    expect(keyTarget(key('ArrowRight'), 5, 6)).toBeNull();
    expect(keyTarget(key('Home'), 0, 6)).toBeNull();
    expect(keyTarget(key('End'), 5, 6)).toBeNull();
  });

  test('ignores other keys, modified presses and typing', () => {
    const input = document.createElement('input');
    expect(keyTarget(key('ArrowUp'), 2, 6)).toBeNull();
    expect(keyTarget(key('Enter'), 2, 6)).toBeNull();
    expect(keyTarget(key('ArrowRight', { altKey: true }), 2, 6)).toBeNull();
    expect(keyTarget(key('ArrowRight', { ctrlKey: true }), 2, 6)).toBeNull();
    expect(keyTarget(key('ArrowLeft', { metaKey: true }), 2, 6)).toBeNull();
    expect(keyTarget(key('End', { shiftKey: true }), 2, 6)).toBeNull();
    expect(keyTarget(key('ArrowRight', { target: input }), 2, 6)).toBeNull();
  });
});

describe('canTurnPages', () => {
  const win = ({ reduced = false, matchMedia = true, resize = true } = {}) => ({
    ...(matchMedia ? { matchMedia: (query) => ({ matches: reduced && query.includes('reduce') }) } : {}),
    ...(resize ? { ResizeObserver: function ResizeObserver() {} } : {}),
  });

  test('turns pages where the browser can lay out a book and motion is welcome', () => {
    expect(canTurnPages(win())).toBe(true);
  });

  test('keeps the plain list under reduced motion or without the browser parts a book needs', () => {
    expect(canTurnPages(win({ reduced: true }))).toBe(false);
    expect(canTurnPages(win({ matchMedia: false }))).toBe(false);
    expect(canTurnPages(win({ resize: false }))).toBe(false);
    expect(canTurnPages(undefined)).toBe(false);
  });
});
