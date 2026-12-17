// Quality that follows the machine. A heavy scene feeds its frame times in; when a whole window of
// them is slow the governor steps one level down (a lower resolution, fewer frames) and tells the
// scene. It only ever goes down: climbing back would trade the lag for a visible wobble. The level
// is remembered for the visit, and past a mark the page drops its costly CSS too (styles/perf.css).

const DEFAULTS = Object.freeze({ slowMs: 24, window: 45, settle: 30, stallMs: 250 });

export const PERF_KEY = 'kaptan-perf';
export const PERF_ATTR = 'data-perf';
/** From this level on the page itself (blur, SVG filters) is set to its light version. */
export const LOW_FROM = 2;
// Hints of a small machine: start one step down instead of making it lag first.
const FEW_CORES = 4;
const LITTLE_MEMORY_GB = 4;

/**
 * @param {{ levels: number, start?: number, slowMs?: number, window?: number, settle?: number,
 *   stallMs?: number, onChange?: (level: number) => void }} options
 *   `window` frames are averaged; over `slowMs` the level steps down, then `settle` frames are skipped.
 * @returns {{ readonly level: number, sample: (deltaMs: number) => number }}
 */
export function createFrameGovernor({ levels, start = 0, onChange = () => {}, ...tuning }) {
  const { slowMs, window: size, settle, stallMs } = { ...DEFAULTS, ...tuning };
  const last = Math.max(0, levels - 1);
  let level = Math.min(Math.max(Math.round(start) || 0, 0), last);
  let total = 0;
  let count = 0;
  let skip = 0;

  const sample = (deltaMs) => {
    // not a frame time, or a stall (hidden tab, a long task): neither says the scene is too heavy
    if (!(deltaMs > 0) || deltaMs > stallMs || level >= last) return level;
    if (skip > 0) {
      skip -= 1;
      return level;
    }
    total += deltaMs;
    count += 1;
    if (count < size) return level;
    const slow = total / count > slowMs;
    total = 0;
    count = 0;
    if (!slow) return level;
    level += 1;
    skip = settle;
    onChange(level);
    return level;
  };

  return {
    get level() {
      return level;
    },
    sample,
  };
}

/** The level to start from: the one remembered for this visit, else one down on a small machine. */
export function startLevel(win) {
  try {
    const stored = Number.parseInt(win.sessionStorage?.getItem(PERF_KEY) ?? '', 10);
    if (Number.isInteger(stored) && stored >= 0) return stored;
  } catch {
    // storage blocked: fall through to the machine hint
  }
  const { hardwareConcurrency: cores, deviceMemory: memory } = win.navigator ?? {};
  return cores <= FEW_CORES || memory <= LITTLE_MEMORY_GB ? 1 : 0;
}

/** Remembers the level for the visit and, from LOW_FROM, marks the page for its light CSS. */
export function markPerf(win, level) {
  if (level >= LOW_FROM) win.document.documentElement.setAttribute(PERF_ATTR, 'low');
  try {
    win.sessionStorage?.setItem(PERF_KEY, String(level));
  } catch {
    // storage blocked: the level simply is not remembered
  }
}
