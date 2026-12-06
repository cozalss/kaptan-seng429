import { describe, expect, it } from 'vitest';
import { CRAFT, bloomSeed, craftFunctions, frontFibre, hatchInk, hatchWidth, inkRamp } from './sea-craft.js';
import { EXIT } from './sea-swell.js';
import { fragment } from './sea-shader.js';

const mean = (fn, steps = 2000) => {
  let sum = 0;
  for (let i = 0; i < steps; i += 1) sum += fn((i + 0.5) / steps);
  return sum / steps;
};

describe('hatching (an etched line screen in the dark bands)', () => {
  it('leaves pale washes and the sky alone and thickens its lines with the ink', () => {
    expect(hatchWidth(0)).toBe(0);
    expect(hatchWidth(CRAFT.hatch.from)).toBe(0);
    expect(hatchWidth(1)).toBe(1);
    let previous = 0;
    for (let ink = 0; ink <= 1; ink += 0.01) {
      expect(hatchWidth(ink)).toBeGreaterThanOrEqual(previous);
      previous = hatchWidth(ink);
    }
  });

  it('keeps the tone of the band: the screen moves ink into lines, it does not darken or lighten on average', () => {
    [0.3, 0.55, 0.7, 0.85, 0.95].forEach((ink) => {
      expect(mean((s) => hatchInk(ink, s))).toBeCloseTo(ink, 2);
    });
  });

  it('is subtle: a line never moves the ink by more than the hatch strength', () => {
    for (let ink = 0; ink <= 1; ink += 0.05) {
      for (let s = 0; s <= 1; s += 0.05) {
        const out = hatchInk(ink, s);
        expect(Math.abs(out - ink)).toBeLessThanOrEqual(CRAFT.hatch.strength + 1e-9);
        expect(out).toBeGreaterThanOrEqual(0);
        expect(out).toBeLessThanOrEqual(1);
      }
    }
    expect(CRAFT.hatch.strength).toBeLessThanOrEqual(0.3);
  });

  it('draws lines darker than the gaps between them inside a dark band', () => {
    expect(hatchInk(0.75, 0)).toBeGreaterThan(hatchInk(0.75, 1));
  });
});

describe('ink blooms (drifting cells inside the washes)', () => {
  it('keeps every drifting seed inside its own cell, so the cell search stays valid', () => {
    for (let h = 0; h <= 1; h += 0.05) {
      for (let t = 0; t < 200; t += 1.7) {
        const seed = bloomSeed(h, t);
        expect(seed).toBeGreaterThanOrEqual(0.5 - CRAFT.bloom.drift - 1e-9);
        expect(seed).toBeLessThanOrEqual(0.5 + CRAFT.bloom.drift + 1e-9);
      }
    }
    expect(CRAFT.bloom.drift).toBeLessThan(0.5);
  });

  it('drifts very slowly (a sumi bleed, not a lava lamp)', () => {
    // fastest seed speed in cells per second
    expect(CRAFT.bloom.drift * CRAFT.bloom.speed).toBeLessThan(0.02);
    expect(bloomSeed(0.3, 10)).not.toBeCloseTo(bloomSeed(0.3, 30), 3);
  });
});

describe('ink gradient map (ink value → paper, indigo wash, navy-black ink)', () => {
  it('is bare paper at no ink and only ever mixes the three palette tokens', () => {
    expect(inkRamp(0, 1)).toEqual({ paper: 1, indigo: 0, ink: 0 });
    for (let v = 0; v <= 1; v += 0.05) {
      for (let tint = 0; tint <= 1; tint += 0.25) {
        const { paper, indigo, ink } = inkRamp(v, tint);
        expect(paper + indigo + ink).toBeCloseTo(1, 10);
        [paper, indigo, ink].forEach((w) => expect(w).toBeGreaterThanOrEqual(0));
      }
    }
  });

  it('keeps light washes indigo and lets only dense ink go navy-black', () => {
    const light = inkRamp(0.15, 1);
    expect(light.indigo).toBeGreaterThan(light.ink);
    const dense = inkRamp(1, 1);
    expect(dense.ink).toBeCloseTo(1, 6);
    let previous = 0;
    for (let v = 0; v <= 1; v += 0.02) {
      expect(inkRamp(v, 1).ink).toBeGreaterThanOrEqual(previous - 1e-12);
      previous = inkRamp(v, 1).ink;
    }
  });
});

describe('fibre bleed along the drying front', () => {
  it('stays inside the ragged margin the stage relies on (sea-swell EXIT.ragged)', () => {
    const silhouette = EXIT.front.reduce((sum, wave) => sum + wave.amp, 0);
    const reach = Math.max(...[0, 0.25, 0.5, 0.75, 1].map((fibre) => -frontFibre(fibre)));
    expect(reach).toBeLessThanOrEqual(CRAFT.bleed.frontReach + 1e-12);
    expect(EXIT.ragged).toBeGreaterThanOrEqual(silhouette + EXIT.wobble + EXIT.feather * (1 + CRAFT.bleed.frontReach));
  });

  it('pulls the edge back where the paper is bare and carries ink out along the fibres', () => {
    expect(frontFibre(0)).toBeGreaterThan(0);
    expect(frontFibre(1)).toBeLessThan(0);
    expect(frontFibre(5)).toBe(-CRAFT.bleed.frontReach);
  });
});

describe('craft shader code', () => {
  it('declares the craft functions and trims the cell search and fibres on compact screens', () => {
    const wide = craftFunctions({ compact: false });
    const compact = craftFunctions({ compact: true });
    ['float hatchInk(', 'vec2 bloomCells(', 'vec2 paperField(', 'vec3 inkRamp('].forEach((name) => {
      expect(wide).toContain(name);
      expect(compact).toContain(name);
    });
    expect(wide).toContain('j <= 1');
    expect(compact).not.toContain('j <= 1');
    expect(compact.length).toBeLessThan(wide.length);
  });

  it('fades the anti-aliased line out where the screen has no line, so pale paper carries no ghost hatching', () => {
    expect(craftFunctions()).toContain('* smoothstep(0.0, aa, width)');
  });

  it('hatches phones at most half as strongly as wide screens (a faint etched texture, not stripes)', () => {
    expect(CRAFT.hatch.compactStrength).toBeLessThanOrEqual(CRAFT.hatch.strength / 2);
    expect(craftFunctions({ compact: true })).toContain(`ink + ${CRAFT.hatch.compactStrength} * (line - width)`);
    expect(craftFunctions({ compact: false })).toContain(`ink + ${CRAFT.hatch.strength} * (line - width)`);
  });

  it('is part of the sea fragment shader, which stays GLSL 1.00 (no derivatives or dynamic indexing)', () => {
    const source = fragment({ octaves: 3, compact: true });
    expect(source).toContain('vec3 inkRamp(');
    expect(source).not.toMatch(/fwidth|dFdx|dFdy|#version/);
  });
});
