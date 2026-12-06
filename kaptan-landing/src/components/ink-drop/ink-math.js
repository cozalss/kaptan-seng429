// Pure maths for the colophon's ink drop ("the last word is yours"): grid sizes, how a drop blooms,
// how the ink dries, the frame budget, the brush feed and the still-print decision. No DOM, no GL.
// The GPU side (ink-shaders.js, ink-sim.js) follows Volcomix/ink-drop and MarinovM03/suminagashi
// (both MIT); see THIRD_PARTY_NOTICES.md.

export const INK = Object.freeze({
  // dye grid = half the CSS box; velocity/pressure grid = half of that, capped
  dyeScale: 0.5,
  dyeMaxSide: 1024,
  simScale: 0.25,
  simMaxSide: 256,
  pressureIterations: 18,
  // a drop: how much paper it would cover (uv² of the short side) and how fast it gives its ink up (s)
  dropArea: 0.012,
  dropTau: 0.9,
  idleDropArea: 0.02,
  idleDropTau: 1.8,
  // drying: dye half-life and how fast the water stills (s)
  dryHalfLife: 3.2,
  stillHalfLife: 0.9,
  // frame budget: full rate while the ink moves, 30 fps while it dries, nothing once it is dry
  activeMs: 1800,
  settleMs: 16000,
  activeFps: 60,
  idleFps: 30,
  // a drop's eddies: how far from the centre (uv) and how hard (uv/s)
  eddyReach: 0.06,
  eddyForce: 1.1,
  // brush feed: px/ms → 0..1
  feedGain: 0.9,
  feedThreshold: 0.04,
});

/** The texture size for a CSS box at `scale`, long side capped at `maxSide`, never empty. */
export function gridSize(cssWidth, cssHeight, scale, maxSide) {
  const w = Math.max(0, cssWidth) * scale;
  const h = Math.max(0, cssHeight) * scale;
  const fit = Math.min(1, maxSide / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * fit)), height: Math.max(1, Math.round(h * fit)) };
}

/** Paper the drop has covered `t` s after it fell: it gives its ink up on an exponential. */
export function bloomedArea(t, total, tau) {
  return total * (1 - Math.exp(-Math.max(0, t) / tau));
}

/**
 * The disc pushed out between `t0` and `t1`: its area is exactly the ink released in that frame, so
 * the bloom grows fast at first and settles, the way a drop opens on still water.
 */
export function bloomStepRadius(t0, t1, total, tau) {
  if (!(t1 > t0)) return 0;
  const area = bloomedArea(t1, total, tau) - bloomedArea(t0, total, tau);
  return Math.sqrt(Math.max(0, area) / Math.PI);
}

/**
 * A drop's area is measured in page heights²; on a tall, narrow page that would flood the column,
 * so there the area shrinks with the width-to-height ratio.
 */
export function dropAreaFor(area, width, height) {
  if (!(width > 0 && height > 0)) return area;
  return area * Math.min(1, width / height);
}

/** Multiply the dye by this each step: it halves once per `halfLife`, whatever the frame rate. */
export function decayFactor(dt, halfLife) {
  return 0.5 ** (Math.max(0, dt) / halfLife);
}

/** Milliseconds between frames given the time since ink last touched the paper; Infinity = stop. */
export function frameInterval(msSinceInk) {
  if (msSinceInk > INK.settleMs) return Infinity;
  return 1000 / (msSinceInk < INK.activeMs ? INK.activeFps : INK.idleFps);
}

/** Brush feed (after suminagashi): the faster the stroke, the more ink, 0..1; jitter feeds none. */
export function strokeFeed(dxPx, dyPx, dtMs) {
  if (!(dtMs > 0)) return 0;
  const feed = Math.min(1, (Math.hypot(dxPx, dyPx) / dtMs) * INK.feedGain);
  return feed < INK.feedThreshold ? 0 : feed;
}

/** A client point → texture space (0..1, y up) inside `rect`. */
export function toUv(clientX, clientY, rect) {
  const x = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
  const y = rect.height > 0 ? 1 - (clientY - rect.top) / rect.height : 1;
  return { x, y };
}

/**
 * Where the drop that falls by itself lands: beside the title in the wide page's open margin; on
 * narrow screens low and to the left, beside the end mark (clear of the type and the call to action).
 */
export function idleDropPoint(width, height) {
  if (width >= 1024 && height > 0) return { x: 0.8, y: 0.62 };
  return { x: 0.2, y: 0.17 };
}

/** mulberry32: a tiny seeded generator, so a drop's eddies are reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A few small kicks around a drop, mostly outward with a swirl, so its rim breaks into tendrils
 * instead of staying a perfect disc (the pressure solve keeps them from simply inflating it).
 */
export function dropEddies(seed) {
  const random = rng(seed);
  const count = 3 + Math.floor(random() * 4);
  const turn = random() * Math.PI * 2;
  return Array.from({ length: count }, (_, i) => {
    const angle = turn + (i / count) * Math.PI * 2 + (random() - 0.5) * 0.9;
    const reach = INK.eddyReach * (0.45 + 0.55 * random());
    const force = INK.eddyForce * (0.35 + 0.65 * random());
    const swirl = (random() - 0.5) * 1.4;
    return {
      dx: Math.cos(angle) * reach,
      dy: Math.sin(angle) * reach,
      fx: Math.cos(angle + swirl) * force,
      fy: Math.sin(angle + swirl) * force,
    };
  });
}

/** Reduced motion, save-data and low-power devices get the printed still bloom instead. */
export function shouldPrintStatic({ reducedMotion, saveData, deviceMemory, cores }) {
  if (reducedMotion || saveData) return true;
  if (typeof deviceMemory === 'number' && deviceMemory < 2) return true;
  return typeof cores === 'number' && cores <= 2;
}
