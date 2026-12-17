import { describe, expect, test } from 'vitest';
import { LOW_FROM, PERF_ATTR, PERF_KEY, createFrameGovernor, markPerf, startLevel } from './frame-governor.js';

const feed = (governor, ms, frames) => {
  for (let i = 0; i < frames; i += 1) governor.sample(ms);
};

describe('createFrameGovernor', () => {
  test('stays at the first level while frames are fast', () => {
    const changes = [];
    const governor = createFrameGovernor({ levels: 4, onChange: (level) => changes.push(level) });

    feed(governor, 16.7, 400);

    expect(governor.level).toBe(0);
    expect(changes).toEqual([]);
  });

  test('steps down one level after a window of slow frames', () => {
    const changes = [];
    const governor = createFrameGovernor({ levels: 4, window: 10, settle: 5, onChange: (level) => changes.push(level) });

    feed(governor, 40, 10);

    expect(governor.level).toBe(1);
    expect(changes).toEqual([1]);
  });

  test('waits for the settle frames after a change before judging again', () => {
    const governor = createFrameGovernor({ levels: 4, window: 10, settle: 5 });

    feed(governor, 40, 10);
    feed(governor, 40, 14); // 5 settle frames + 9 of the next window

    expect(governor.level).toBe(1);
    governor.sample(40);
    expect(governor.level).toBe(2);
  });

  test('never goes past the last level and never climbs back', () => {
    const changes = [];
    const governor = createFrameGovernor({ levels: 3, window: 4, settle: 0, onChange: (level) => changes.push(level) });

    feed(governor, 60, 40);
    feed(governor, 8, 400);

    expect(governor.level).toBe(2);
    expect(changes).toEqual([1, 2]);
  });

  test('ignores a stall (a hidden tab, a long task) instead of counting it as a slow frame', () => {
    const governor = createFrameGovernor({ levels: 4, window: 4, settle: 0 });

    feed(governor, 16, 3);
    governor.sample(900);
    governor.sample(16);

    expect(governor.level).toBe(0);
  });

  test('ignores samples that are not a positive number', () => {
    const governor = createFrameGovernor({ levels: 4, window: 2, settle: 0 });

    [NaN, 0, -5, undefined].forEach((ms) => governor.sample(ms));
    feed(governor, 16, 2);

    expect(governor.level).toBe(0);
  });

  test('starts at the level it is given, clamped to the levels it has', () => {
    expect(createFrameGovernor({ levels: 4, start: 2 }).level).toBe(2);
    expect(createFrameGovernor({ levels: 4, start: 9 }).level).toBe(3);
    expect(createFrameGovernor({ levels: 4, start: -1 }).level).toBe(0);
  });
});

describe('startLevel', () => {
  const win = ({ stored = null, cores, memory } = {}) => ({
    sessionStorage: { getItem: (key) => (key === PERF_KEY ? stored : null) },
    navigator: { hardwareConcurrency: cores, deviceMemory: memory },
  });

  test('returns the level remembered for this visit', () => {
    expect(startLevel(win({ stored: '2', cores: 16, memory: 8 }))).toBe(2);
  });

  test('starts one level down on a machine with few cores or little memory', () => {
    expect(startLevel(win({ cores: 4, memory: 8 }))).toBe(1);
    expect(startLevel(win({ cores: 8, memory: 4 }))).toBe(1);
  });

  test('starts at full quality otherwise, also when the browser says nothing', () => {
    expect(startLevel(win({ cores: 8, memory: 8 }))).toBe(0);
    expect(startLevel(win())).toBe(0);
  });

  test('falls back to the machine hint when the stored value is unreadable', () => {
    expect(startLevel(win({ stored: 'x', cores: 2 }))).toBe(1);
    expect(startLevel({ navigator: {}, get sessionStorage() { throw new Error('blocked'); } })).toBe(0);
  });
});

describe('markPerf', () => {
  const stage = () => {
    const stored = new Map();
    const root = document.createElement('html');
    return { root, stored, win: { document: { documentElement: root }, sessionStorage: { setItem: (k, v) => stored.set(k, v) } } };
  };

  test('remembers the level for the rest of the visit', () => {
    const { win, stored, root } = stage();

    markPerf(win, 1);

    expect(stored.get(PERF_KEY)).toBe('1');
    expect(root.hasAttribute(PERF_ATTR)).toBe(false);
  });

  test('marks the page as low once the level reaches the low mark', () => {
    const { win, root } = stage();

    markPerf(win, LOW_FROM);

    expect(root.getAttribute(PERF_ATTR)).toBe('low');
  });

  test('still marks the page when storage is blocked', () => {
    const root = document.createElement('html');
    const win = { document: { documentElement: root }, get sessionStorage() { throw new Error('blocked'); } };

    markPerf(win, LOW_FROM);

    expect(root.getAttribute(PERF_ATTR)).toBe('low');
  });
});
