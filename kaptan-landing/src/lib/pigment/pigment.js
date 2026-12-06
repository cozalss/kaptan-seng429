// Pigment mixing for the Canvas 2D ink scenes (the agent plates, the Pusula interlude): where a wash
// lies over paper or over another wash, its colour is mixed the way watercolour pigment mixes
// (Kubelka–Munk, via spectral.js) instead of the canvas's plain alpha blend, which greys a thin
// indigo wash out. Nothing here runs per frame or per pixel: a scene builds its few colours once
// with `buildPalette` when its chunk loads (a mix costs ≈ 0.03 ms), then fills with plain hex.
// Only lazy chunks import this file, so spectral.js never reaches the first load.

import spectral from 'spectral.js';

const LIGHTNESS_STEPS = 14; // bisection steps for washOver (6e-5 in concentration: below one 8-bit step)

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(Math.max(v, 0), 255)).toString(16).padStart(2, '0')).join('')}`;
const color = (hex) => new spectral.Color(hex);

/** OKLab lightness (0 = black, 1 = white) of a #rrggbb colour. */
export function lightness(hex) {
  return color(hex).OKLab[0];
}

/** The canvas's own blend: `top` at `alpha` over `ground` (sRGB), as #rrggbb. */
export function alphaOver(top, ground, alpha) {
  const t = channels(top);
  const g = channels(ground);
  return toHex(t.map((v, i) => v * alpha + g[i] * (1 - alpha)));
}

/** Kubelka–Munk mix: `t` parts of pigment `a` to `1 − t` of `b`, as lowercase #rrggbb. */
export function pigmentMix(a, b, t) {
  if (t >= 1) return a.toLowerCase();
  if (t <= 0) return b.toLowerCase();
  return spectral.mix([color(a), t], [color(b), 1 - t]).toString().toLowerCase();
}

/**
 * The wash `pigment` laid over `ground` as thin as the old `alpha` fill: the pigment mix with the
 * same OKLab lightness as the alpha blend, so the scene's values (how dark each shadow reads) stay
 * as designed and only the colour becomes pigment — a clear, luminous indigo, not a grey film.
 */
export function washOver(pigment, ground, alpha) {
  const target = lightness(alphaOver(pigment, ground, alpha));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < LIGHTNESS_STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    if (lightness(pigmentMix(pigment, ground, mid)) > target) lo = mid;
    else hi = mid;
  }
  return pigmentMix(pigment, ground, (lo + hi) / 2);
}

/**
 * The colour that, filled with `globalCompositeOperation = 'multiply'`, turns `ground` into `tint`.
 * A multiplied fill behaves like a transparent glaze: over its own ground it gives the pigment tint
 * exactly, the lines under it still show, and two glazes that overlap darken like two layers of wash.
 */
export function glazeFor(tint, ground) {
  const t = channels(tint);
  const g = channels(ground);
  return toHex(t.map((v, i) => (g[i] > 0 ? (v / g[i]) * 255 : 255)));
}

/**
 * A drop-in for a translucent wash fill (`rgba(…, alpha)`): the colour and opacity that land exactly
 * on the pigment tint washOver(pigment, ground, alpha) where they lie on bare `ground`, while staying
 * translucent like before — lines under the wash still show, and where two of these washes overlap
 * they deepen. A clear tint can need a little more opacity than the old grey film did; the alpha is
 * raised only as far as that needs (to the next hundredth).
 * @returns {string} 'rgba(r, g, b, a)'
 */
export function washFill(pigment, ground, alpha) {
  const t = channels(washOver(pigment, ground, alpha));
  const g = channels(ground);
  let need = alpha;
  t.forEach((v, i) => {
    if (v < g[i]) need = Math.max(need, (g[i] - v) / g[i]);
    else if (v > g[i]) need = Math.max(need, (v - g[i]) / (255 - g[i]));
  });
  const a = Math.min(1, Math.ceil(need * 100 - 1e-9) / 100);
  const rgb = t.map((v, i) => Math.round(Math.min(Math.max(g[i] + (v - g[i]) / a, 0), 255)));
  return `rgba(${rgb.join(', ')}, ${a})`;
}

/**
 * Builds a frozen { name: colour } table from recipes:
 * `{ wash, over, alpha }` → washOver (#rrggbb); add `glaze: true` for its multiply colour (glazeFor)
 * or `fill: true` for its translucent drop-in (washFill, an rgba() string);
 * `{ mix: [a, b], t }` → pigmentMix (#rrggbb).
 * @param {Record<string, { wash?: string, over?: string, alpha?: number, glaze?: boolean, fill?: boolean, mix?: [string, string], t?: number }>} recipes
 * @returns {Readonly<Record<string, string>>}
 */
export function buildPalette(recipes) {
  const table = {};
  for (const [name, r] of Object.entries(recipes)) {
    if (r.mix && typeof r.t === 'number') table[name] = pigmentMix(r.mix[0], r.mix[1], r.t);
    else if (r.wash && r.over && typeof r.alpha === 'number') {
      if (r.fill) table[name] = washFill(r.wash, r.over, r.alpha);
      else {
        const tint = washOver(r.wash, r.over, r.alpha);
        table[name] = r.glaze ? glazeFor(tint, r.over) : tint;
      }
    } else throw new Error(`pigment recipe "${name}" needs { wash, over, alpha } or { mix, t }`);
  }
  return Object.freeze(table);
}
