// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { NUDGE_CLASS, NUDGE_MAX_MS, armNudge } from './nudge.js';

function fakeObserver() {
  const state = { callback: null, disconnected: false };
  class IO {
    constructor(callback) {
      state.callback = callback;
    }
    observe() {}
    disconnect() {
      state.disconnected = true;
    }
  }
  return { IO, state };
}

const slot = () => document.createElement('div');

describe('armNudge', () => {
  it('pulses once the slot is seen', () => {
    const { IO, state } = fakeObserver();
    const el = slot();
    armNudge({ slot: el, IntersectionObserverImpl: IO });
    expect(el.classList.contains(NUDGE_CLASS)).toBe(false);
    state.callback([{ isIntersecting: false }]);
    expect(el.classList.contains(NUDGE_CLASS)).toBe(false);
    state.callback([{ isIntersecting: true }]);
    expect(el.classList.contains(NUDGE_CLASS)).toBe(true);
  });

  it('ends at the first touch of the bench', () => {
    const { IO, state } = fakeObserver();
    const el = slot();
    armNudge({ slot: el, IntersectionObserverImpl: IO });
    state.callback([{ isIntersecting: true }]);
    el.dispatchEvent(new Event('pointerdown'));
    expect(el.classList.contains(NUDGE_CLASS)).toBe(false);
  });

  it('ends by itself after the time limit', () => {
    const { IO, state } = fakeObserver();
    const el = slot();
    const setTimer = vi.fn((fn) => fn);
    armNudge({ slot: el, IntersectionObserverImpl: IO, setTimer, clearTimer: () => {} });
    state.callback([{ isIntersecting: true }]);
    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), NUDGE_MAX_MS);
    setTimer.mock.calls[0][0]();
    expect(el.classList.contains(NUDGE_CLASS)).toBe(false);
  });

  it('never pulses after an interaction that came first', () => {
    const { IO, state } = fakeObserver();
    const el = slot();
    armNudge({ slot: el, IntersectionObserverImpl: IO });
    el.dispatchEvent(new Event('keydown'));
    state.callback([{ isIntersecting: true }]);
    expect(el.classList.contains(NUDGE_CLASS)).toBe(false);
  });

  it('does nothing under reduced motion or without an observer', () => {
    const { IO, state } = fakeObserver();
    const el = slot();
    armNudge({ slot: el, reduced: true, IntersectionObserverImpl: IO });
    expect(state.callback).toBeNull();
    expect(armNudge({ slot: el, IntersectionObserverImpl: undefined })).toBeTypeOf('function');
  });
});
