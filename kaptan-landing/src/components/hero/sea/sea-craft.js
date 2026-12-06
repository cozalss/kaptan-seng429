// The ink sea's craft layer: the print qualities that make the sea read as sumi on rice paper rather
// than a digital gradient. Techniques after Propagande's "Ink Shader" for Codrops (MIT,
// github.com/propagande-studio/Codrops-Ink-Shader: its line-screen hatching thresholded by ink
// depth, per-pixel paper grain, drifting Voronoi ink and gradient map), rewritten for one GLSL 1.00
// pass on our palette:
//  - hatching: an etched diagonal line screen in the dark bands; line width follows the ink, and the
//    screen only moves ink into lines (the band keeps its tone);
//  - paper: tooth and long crossing fibres that the ink soaks into (and shows through the ink);
//  - blooms: slow drifting cells inside the washes, pale hearts and darker tide-line rims (sumi
//    bleeding wet-in-wet);
//  - bleed: the crest strokes and the drying front feather out along the paper's fibres;
//  - ramp: a gradient map from ink value to paper → indigo wash → navy-black ink (no new colour).
// Pure numbers and JS mirrors of the shader maths (unit-tested), plus the GLSL they generate.

export const CRAFT = Object.freeze({
  // pitch: CSS px between lines; from/to: ink value where lines start / fill the band;
  // strength: how far a line moves the ink (subtle; compactStrength on phones, where the same pitch
  // reads as stripes); wobble: hand-cut drift of the lines (in pitches).
  hatch: Object.freeze({ pitch: 4.5, from: 0.48, to: 1, strength: 0.13, compactStrength: 0.05, wobble: 1.4 }),
  // tooth/fibre: how much the paper's tooth and fibres change how much ink a spot soaks up.
  paper: Object.freeze({ tooth: 0.28, fibre: 0.07 }),
  // cells per canvas height, stretch: how much wider than tall (washes pool along the swell), seed
  // drift (share of a cell, < 0.5), drift speed (rad/s), warp of the cell field, rim width (in
  // f2 - f1), strength on the wash.
  bloom: Object.freeze({ cells: 3, stretch: 2.4, drift: 0.3, speed: 0.045, warp: 0.5, rim: 0.08, strength: 0.26 }),
  // crest: width of the fibrous halo on the crest strokes (canvas units); frontGain/frontReach: how
  // far the fibres push the drying front, in feathers (reach is bounded by EXIT.ragged).
  bleed: Object.freeze({ crest: 0.0042, frontGain: 1.7, frontReach: 0.8 }),
  // ink values over which the hue runs from the indigo wash to the navy-black ink
  ramp: Object.freeze({ from: 0.2, to: 0.95 }),
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smoothstep = (edge0, edge1, value) => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** GLSL float literal. */
export const glslFloat = (value) => {
  const text = String(Number(value.toFixed(5)));
  return text.includes('.') || text.includes('e') ? text : `${text}.0`;
};
const f = glslFloat;

/** Share of a hatch pitch the line covers at this ink value (0 below `from`, 1 at `to`). */
export function hatchWidth(ink) {
  const { from, to } = CRAFT.hatch;
  return clamp01((ink - from) / (to - from));
}

/**
 * Ink after the line screen at `s` (0 on a line's centre, 1 midway between lines): lines darker,
 * gaps lighter, and the mean over a pitch equal to the ink it was given.
 */
export function hatchInk(ink, s) {
  const width = hatchWidth(ink);
  const line = s < width ? 1 : 0;
  return clamp01(ink + CRAFT.hatch.strength * (line - width));
}

/** A bloom seed's offset inside its cell (0–1) for a cell hash `h` at time `t`. */
export function bloomSeed(h, t) {
  const { drift, speed } = CRAFT.bloom;
  return 0.5 + drift * Math.sin(t * speed + 6.2831853 * h);
}

/** Gradient-map weights of the three palette inks for ink value `v` and depth tint `tint`. */
export function inkRamp(v, tint) {
  const value = clamp01(v);
  const dark = clamp01(tint) * smoothstep(CRAFT.ramp.from, CRAFT.ramp.to, value);
  return { paper: 1 - value, indigo: value * (1 - dark), ink: value * dark };
}

/** How the paper's absorbency (0 bare – 1 on a fibre) moves the drying front, in feathers (+ = drier). */
export function frontFibre(absorb) {
  const { frontGain, frontReach } = CRAFT.bleed;
  return Math.max(-frontReach, Math.min(frontReach, (0.5 - absorb) * frontGain));
}

/** One fibre direction: thin ridges along `angle`, bent by a slow warp. */
function fibreRidge(angle, offset) {
  const c = f(Math.cos(angle));
  const s = f(Math.sin(angle));
  return `fibreRidge(vec2(${c} * css.x + ${s} * css.y, ${c} * css.y - ${s} * css.x) + vec2(${f(offset)}, bend))`;
}

/**
 * GLSL for the craft functions; `compact` (phones) searches 2×2 bloom cells instead of 3×3 and
 * lays one fibre direction instead of two. Needs `hash`, `noise`, `uTime`, `uDpr`, `uIndigo`, `uInk`.
 */
export function craftFunctions({ compact = false } = {}) {
  const { hatch, bloom, ramp } = CRAFT;
  const search = compact
    ? `  vec2 base = cell + step(0.5, local) - 1.0;
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      vec2 o = base + vec2(float(i), float(j));`
    : `  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = cell + vec2(float(i), float(j));`;
  const fibres = compact ? fibreRidge(0.62, 0) : `max(${fibreRidge(0.62, 0)}, ${fibreRidge(-0.9, 37.0)})`;
  return `
// Paper: x = tooth (0–1), y = fibres (thin crossing ridges, 0–1). Sized in CSS px.
float fibreRidge(vec2 p) {
  float r = 1.0 - abs(noise(p * vec2(0.012, 0.36)) * 2.0 - 1.0);
  r *= r;
  r *= r;
  return r * r;
}
vec2 paperField(vec2 css) {
  float tooth = noise(css * 0.9) * 0.5 + noise(css * 0.21) * 0.5;
  float bend = noise(css * 0.006) * 9.0;
  // fibres lie in loose drifts, not an even mesh
  return vec2(tooth, ${fibres} * smoothstep(0.55, 0.85, noise(css * 0.008 + 3.7)));
}

// Etched line screen: s is 0 on a line's centre, 1 between lines; aa is one device px in s.
float hatchInk(float ink, float s, float aa) {
  float width = clamp((ink - ${f(hatch.from)}) / ${f(hatch.to - hatch.from)}, 0.0, 1.0);
  // the anti-aliased edge must not leave a ghost line where there is no line (width 0) or a ghost
  // gap where the band is solid (width 1)
  float line = (1.0 - smoothstep(width - aa, width + aa, s)) * smoothstep(0.0, aa, width);
  line = max(line, smoothstep(1.0 - aa, 1.0, width));
  return clamp(ink + ${f(compact ? hatch.compactStrength : hatch.strength)} * (line - width), 0.0, 1.0);
}

// Drifting cells: x = distance to the nearest seed, y = f2 - f1 (0 on the rims).
vec2 bloomCells(vec2 p) {
  vec2 cell = floor(p);
  vec2 local = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
${search}
      vec2 h = vec2(hash(o), hash(o + 19.19));
      vec2 seed = o + 0.5 + ${f(bloom.drift)} * sin(uTime * ${f(bloom.speed)} + 6.2831853 * h);
      float d = distance(p, seed);
      f2 = min(f2, max(f1, d));
      f1 = min(f1, d);
    }
  }
  return vec2(f1, f2 - f1);
}

// Gradient map: paper → indigo wash → navy-black ink by ink value; tint is how deep the ink sits.
vec3 inkRamp(float v, float tint, vec3 paper) {
  float dark = clamp(tint, 0.0, 1.0) * smoothstep(${f(ramp.from)}, ${f(ramp.to)}, v);
  return mix(paper, mix(uIndigo, uInk, dark), clamp(v, 0.0, 1.0));
}
`;
}
