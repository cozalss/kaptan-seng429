import { describe, expect, it } from 'vitest';
import { alphaOver, buildPalette, glazeFor, lightness, pigmentMix, washFill, washOver } from './pigment.js';

const PAPER = '#f3f1ec';
const SHEET = '#fffefa';
const INDIGO = '#2a4c8c';
const SUMI = '#121318';
const HEX = /^#[0-9a-f]{6}$/;
const between = (x, a, b) => x >= Math.min(a, b) - 1e-9 && x <= Math.max(a, b) + 1e-9;

describe('alphaOver', () => {
  it('is the plain sRGB alpha blend the canvas does', () => {
    expect(alphaOver('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(alphaOver(INDIGO, PAPER, 0)).toBe(PAPER);
    expect(alphaOver(INDIGO, PAPER, 1)).toBe(INDIGO);
  });
});

describe('pigmentMix', () => {
  it('returns lowercase #rrggbb and the inputs at the ends', () => {
    const m = pigmentMix(INDIGO, SUMI, 0.5);
    expect(m).toMatch(HEX);
    expect(pigmentMix(INDIGO, PAPER, 1)).toBe(INDIGO);
    expect(pigmentMix(INDIGO, PAPER, 0)).toBe(PAPER);
  });

  it('indigo and sumi deepen into a dark that lies between them in lightness', () => {
    const m = pigmentMix(INDIGO, SUMI, 0.5);
    expect(between(lightness(m), lightness(INDIGO), lightness(SUMI))).toBe(true);
  });
});

describe('washOver', () => {
  it('keeps the alpha blend’s lightness (the scene’s values) but mixes like pigment', () => {
    for (const a of [0.06, 0.15, 0.22, 0.26]) {
      const w = washOver(INDIGO, PAPER, a);
      expect(w).toMatch(HEX);
      expect(Math.abs(lightness(w) - lightness(alphaOver(INDIGO, PAPER, a)))).toBeLessThan(0.01);
      expect(between(lightness(w), lightness(INDIGO), lightness(PAPER))).toBe(true);
    }
  });

  it('stays in the indigo family (blue hue, never toward the red)', () => {
    const w = washOver(INDIGO, SHEET, 0.26);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(w.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThanOrEqual(g);
  });

  it('is deterministic', () => {
    expect(washOver(INDIGO, PAPER, 0.22)).toBe(washOver(INDIGO, PAPER, 0.22));
  });
});

describe('glazeFor', () => {
  it('is the multiply colour that turns the ground into the given tint', () => {
    const tint = washOver(INDIGO, PAPER, 0.22);
    const g = glazeFor(tint, PAPER);
    expect(g).toMatch(HEX);
    const [gr, gg, gb] = [1, 3, 5].map((i) => parseInt(g.slice(i, i + 2), 16));
    const [pr, pg, pb] = [1, 3, 5].map((i) => parseInt(PAPER.slice(i, i + 2), 16));
    const [tr, tg, tb] = [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16));
    expect(Math.abs((gr * pr) / 255 - tr)).toBeLessThanOrEqual(1);
    expect(Math.abs((gg * pg) / 255 - tg)).toBeLessThanOrEqual(1);
    expect(Math.abs((gb * pb) / 255 - tb)).toBeLessThanOrEqual(1);
  });

  it('never asks for more than white', () => {
    expect(glazeFor('#ffffff', '#808080')).toBe('#ffffff');
  });
});

describe('washFill', () => {
  const RGBA = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0|1|0\.\d{1,2})\)$/;
  const parse = (s) => s.match(RGBA).slice(1).map(Number);

  it('is a translucent fill that lands on the pigment tint over its ground', () => {
    for (const [ground, a] of [[SHEET, 0.22], [PAPER, 0.15], ['#e3e6e9', 0.16], [SHEET, 0.06]]) {
      const fill = washFill(INDIGO, ground, a);
      expect(fill).toMatch(RGBA);
      const [r, g, b, alpha] = parse(fill);
      expect(alpha).toBeGreaterThanOrEqual(a);
      const landed = alphaOver(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, ground, alpha);
      const tint = washOver(INDIGO, ground, a);
      const err = Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(landed.slice(i, i + 2), 16) - parseInt(tint.slice(i, i + 2), 16))));
      expect(err).toBeLessThanOrEqual(2);
    }
  });

  it('keeps the old alpha when that alpha can already reach the tint', () => {
    const [, , , alpha] = parse(washFill(INDIGO, PAPER, 0.9));
    expect(alpha).toBe(0.9);
  });
});

describe('buildPalette', () => {
  const recipes = {
    shadow: { wash: INDIGO, over: PAPER, alpha: 0.22 },
    shadowGlaze: { wash: INDIGO, over: PAPER, alpha: 0.22, glaze: true },
    shadowFill: { wash: INDIGO, over: PAPER, alpha: 0.22, fill: true },
    cubby: { mix: [INDIGO, SUMI], t: 0.5 },
  };

  it('builds a frozen table of #rrggbb, the same every time', () => {
    const a = buildPalette(recipes);
    const b = buildPalette(recipes);
    expect(a).toEqual(b);
    expect(Object.isFrozen(a)).toBe(true);
    [a.shadow, a.shadowGlaze, a.cubby].forEach((v) => expect(v).toMatch(HEX));
    expect(a.shadowFill).toBe(washFill(INDIGO, PAPER, 0.22));
    expect(a.shadow).toBe(washOver(INDIGO, PAPER, 0.22));
    expect(a.shadowGlaze).toBe(glazeFor(a.shadow, PAPER));
    expect(a.cubby).toBe(pigmentMix(INDIGO, SUMI, 0.5));
  });

  it('rejects a recipe it cannot read', () => {
    expect(() => buildPalette({ bad: { alpha: 0.2 } })).toThrow(/bad/);
  });
});
