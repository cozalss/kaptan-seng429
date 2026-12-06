// "Son söz senin": the colophon's paper takes ink. Pointer down on the page lets a sumi drop open
// like ink on still water; a mouse or pen dragged across blank paper feeds a brush stroke; a tap on
// a phone is one drop and never holds the scroll. The ink dries back to paper. One slow drop falls
// on its own when the page comes into view, so a reader who never touches it still sees it.
// WebGL only while the colophon is on screen (lib/gl-slot.js), torn down on leave; nothing runs
// off screen or in a hidden tab. Without WebGL the printed bloom in footer.css stays.
// Browser-only glue (verified in Chromium, not jsdom).

import { claimGLSlot } from '../../lib/gl-slot.js';
import { pick } from '../../lib/locale.js';
import { INK, decayFactor, dropAreaFor, frameInterval, idleDropPoint, shouldPrintStatic, strokeFeed, toUv } from './ink-math.js';

// The links and buttons keep their clicks; a drop never starts on them.
const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [tabindex]';
// A drag only becomes a brush stroke on blank paper (on the type it stays a text selection).
const BLANK = '.colophon, .colophon__page, [data-ink-drop]';
// Pigment per drop: [sumi, indigo]. Every third drop is the wash; dense sumi thins to indigo anyway.
const SUMI = [2.4, 0.2];
const WASH = [0.15, 1.35];
const IDLE_PIGMENT = [2.1, 0.5];
const IDLE_DELAY_MS = 650;
const MAX_DT = 1 / 30;
const THRESHOLDS = [0, 0.2, 0.4, 0.6, 0.8, 1];

function wantsStill(win) {
  const nav = win.navigator;
  return shouldPrintStatic({
    reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)').matches,
    saveData: nav.connection?.saveData === true,
    deviceMemory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
  });
}

function createHint(layer) {
  const hint = layer.ownerDocument.createElement('span');
  hint.className = 'colophon__ink-hint';
  hint.textContent = pick('Kâğıda dokun.', 'Touch the paper.');
  layer.append(hint);
  placeHint(layer, hint);
  return hint;
}

/** Sets the hint just under the lead (the layer is the section's size, so the offset is measured). */
function placeHint(layer, hint) {
  const lead = layer.parentElement?.querySelector('.colophon__lead');
  if (!lead) return;
  const top = lead.getBoundingClientRect().bottom - layer.getBoundingClientRect().top + 22;
  hint.style.setProperty('--hint-top', `${Math.round(top)}px`);
}

/**
 * @param {HTMLElement | null} section  the colophon (#kolofon)
 * @returns {() => void} destroy
 */
export function initInkDrop(section) {
  const layer = section?.querySelector('[data-ink-drop]');
  const win = section?.ownerDocument.defaultView;
  if (!layer || !win || wantsStill(win) || !('IntersectionObserver' in win)) return () => {};
  const doc = win.document;

  let sim = null;
  let generation = 0;
  let giveBack = null;
  let onScreen = false;
  let failed = false;
  let raf = 0;
  let lastFrame = 0;
  let lastInk = 0;
  let drops = 0;
  let idlePending = false;
  let idleTimer = 0;
  let hint = null;
  let hinted = false;
  let stroke = null;

  const loop = (now) => {
    raf = 0;
    if (!sim || doc.hidden) return;
    const interval = frameInterval(now - lastInk);
    if (interval === Infinity) {
      sim.clear(); // dry: back to clean paper, and no more frames until the next drop
      return;
    }
    raf = win.requestAnimationFrame(loop);
    if (now - lastFrame < interval - 2) return;
    const dt = Math.min((now - lastFrame) / 1000, MAX_DT);
    lastFrame = now;
    if (dt <= 0) return;
    sim.step(dt, decayFactor(dt, INK.dryHalfLife), decayFactor(dt, INK.stillHalfLife));
    sim.render();
  };

  const run = () => {
    if (raf || !sim || doc.hidden) return;
    lastFrame = win.performance.now() - 1000 / INK.activeFps;
    raf = win.requestAnimationFrame(loop);
  };

  const inked = () => {
    lastInk = win.performance.now();
    run();
  };

  const dismissHint = () => {
    hinted = true;
    if (!hint) return;
    const gone = hint;
    hint = null;
    gone.dataset.gone = '';
    win.setTimeout(() => gone.remove(), 700);
  };

  const teardown = () => {
    generation += 1;
    if (raf) win.cancelAnimationFrame(raf);
    raf = 0;
    win.clearTimeout(idleTimer);
    win.removeEventListener('scroll', maybeIdleDrop);
    idlePending = false;
    stroke = null;
    sim?.destroy();
    sim = null;
    hint?.remove();
    hint = null;
    giveBack?.();
    giveBack = null;
  };

  const fallBack = () => {
    failed = true;
    teardown();
    layer.dataset.ink = 'static';
  };

  const wake = () => {
    if (sim || giveBack || failed) return;
    const token = ++generation;
    giveBack = claimGLSlot(teardown);
    import('./ink-sim.js')
      .then(({ createInkSim }) => createInkSim(layer))
      .then((created) => {
        if (token !== generation || !onScreen) {
          created.destroy();
          if (token === generation) teardown();
          return;
        }
        sim = created;
        layer.dataset.ink = 'live';
        if (!hinted) hint = createHint(layer);
        idlePending = true;
        // the IntersectionObserver may not call back once the landing point is in view: watch the scroll until it is
        win.addEventListener('scroll', maybeIdleDrop, { passive: true });
        maybeIdleDrop();
      })
      .catch((error) => {
        if (token !== generation) return;
        console.warn('[kaptan] ink drop unavailable, printing the still bloom', error);
        fallBack();
      });
  };

  /** The slow drop falls once its landing point is on screen. */
  const maybeIdleDrop = () => {
    if (!idlePending || !sim) return;
    const box = section.getBoundingClientRect();
    const p = idleDropPoint(box.width, box.height);
    const y = box.top + (1 - p.y) * box.height;
    if (y < 0 || y > win.innerHeight) return;
    idlePending = false;
    win.removeEventListener('scroll', maybeIdleDrop);
    idleTimer = win.setTimeout(() => {
      if (!sim) return;
      sim.drop(p.x, p.y, { area: dropAreaFor(INK.idleDropArea, box.width, box.height), tau: INK.idleDropTau, pigment: IDLE_PIGMENT, seed: 429 });
      inked();
    }, IDLE_DELAY_MS);
  };

  const observer = new win.IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      onScreen = entry.isIntersecting;
      if (!onScreen) teardown();
      else if (!sim) wake();
      else maybeIdleDrop();
    },
    { threshold: THRESHOLDS },
  );

  const uvOf = (event) => toUv(event.clientX, event.clientY, layer.getBoundingClientRect());

  const onMove = (event) => {
    if (!stroke || !sim) return;
    const dtMs = event.timeStamp - stroke.t;
    if (dtMs <= 0) return;
    const dx = event.clientX - stroke.x;
    const dy = event.clientY - stroke.y;
    const height = layer.clientHeight || 1;
    const uv = uvOf(event);
    sim.stroke(uv.x, uv.y, (dx / height) / (dtMs / 1000), (-dy / height) / (dtMs / 1000), strokeFeed(dx, dy, dtMs), SUMI);
    stroke = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    inked();
  };

  const endStroke = () => {
    stroke = null;
    win.removeEventListener('pointermove', onMove);
    win.removeEventListener('pointerup', endStroke);
    win.removeEventListener('pointercancel', endStroke);
  };

  const onDown = (event) => {
    if (!sim || event.button > 0 || !(event.target instanceof win.Element)) return;
    if (event.target.closest(INTERACTIVE)) return;
    const uv = uvOf(event);
    drops += 1;
    sim.drop(uv.x, uv.y, { area: dropAreaFor(INK.dropArea, layer.clientWidth, layer.clientHeight), tau: INK.dropTau, pigment: drops % 3 === 0 ? WASH : SUMI, seed: drops });
    dismissHint();
    inked();
    // Touch: a tap is a drop; nothing is captured, so the page still scrolls.
    if (event.pointerType === 'touch' || !event.target.matches(BLANK)) return;
    endStroke();
    stroke = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    win.addEventListener('pointermove', onMove, { passive: true });
    win.addEventListener('pointerup', endStroke);
    win.addEventListener('pointercancel', endStroke);
  };

  const onVisibility = () => {
    if (doc.hidden) {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
    } else run();
  };

  let lastWidth = layer.clientWidth;
  const resizer = 'ResizeObserver' in win
    ? new win.ResizeObserver(() => {
        // only a new width re-lays the grid (phones change height while their toolbars slide)
        if (!sim || layer.clientWidth === lastWidth) return;
        lastWidth = layer.clientWidth;
        sim.resize();
        sim.render();
        if (hint) placeHint(layer, hint);
      })
    : null;

  section.addEventListener('pointerdown', onDown, { passive: true });
  doc.addEventListener('visibilitychange', onVisibility);
  resizer?.observe(layer);
  observer.observe(section);

  return () => {
    observer.disconnect();
    resizer?.disconnect();
    section.removeEventListener('pointerdown', onDown);
    doc.removeEventListener('visibilitychange', onVisibility);
    endStroke();
    teardown();
    if (!failed) delete layer.dataset.ink;
  };
}
