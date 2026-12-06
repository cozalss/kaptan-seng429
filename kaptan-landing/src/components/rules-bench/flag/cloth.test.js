import { describe, expect, it } from 'vitest';
import { createCloth, placeCloth, stepCloth } from './cloth.js';

const env = (over = {}) => ({ ox: 10, oy: 20, furl: 0, hoistScale: 1, wind: 1, gust: 0, poke: null, ...over });
const run = (cloth, steps, e) => {
  let motion = 0;
  for (let i = 0; i < steps; i += 1) motion = stepCloth(cloth, 1 / 60, e);
  return motion;
};

describe('cloth', () => {
  it('allocates its grid and constraints once', () => {
    const cloth = createCloth({ cols: 16, rows: 9, length: 120, hoist: 66 });
    expect(cloth.n).toBe(17 * 10);
    // structural + shear + bend (every second node along rows and columns)
    expect(cloth.count).toBe(16 * 10 + 17 * 9 + 2 * 16 * 9 + 15 * 10 + 17 * 8);
    const { x, sx } = cloth;
    run(cloth, 10, env());
    expect(cloth.x).toBe(x);
    expect(cloth.sx).toBe(sx);
  });

  it('keeps the hoist pinned to the halyard', () => {
    const cloth = createCloth({ cols: 8, rows: 5, length: 90, hoist: 50 });
    placeCloth(cloth, 10, 20);
    run(cloth, 60, env({ gust: 1 }));
    for (let r = 0; r <= 5; r += 1) {
      expect(cloth.x[r * 9]).toBe(10);
      expect(cloth.y[r * 9]).toBeCloseTo(20 + (50 * r) / 5, 4);
    }
  });

  it('flies out in the breeze and settles to rest without a gust', () => {
    const cloth = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55 });
    placeCloth(cloth, 10, 20);
    const motion = run(cloth, 600, env());
    expect(motion).toBeLessThan(0.03);
    expect(cloth.x[12]).toBeGreaterThan(10 + 80); // top fly corner held out, not hanging
  });

  it('sags toward the halyard when there is no wind', () => {
    const cloth = createCloth({ cols: 8, rows: 5, length: 90, hoist: 50 });
    placeCloth(cloth, 10, 20);
    run(cloth, 600, env({ wind: 0 }));
    expect(cloth.x[8]).toBeLessThan(10 + 90 * 0.7);
    expect(cloth.y[8]).toBeGreaterThan(20 + 50);
  });

  it('ripples toward the reader in a gust', () => {
    const cloth = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55, seed: 3 });
    placeCloth(cloth, 10, 20);
    run(cloth, 90, env({ gust: 1 }));
    const depth = cloth.z.reduce((m, z) => Math.max(m, Math.abs(z)), 0);
    expect(depth).toBeGreaterThan(2);
    expect(cloth.sx.every(Number.isFinite)).toBe(true);
  });

  it('rolls up narrow when furled and bunches when the hoist is gathered', () => {
    const cloth = createCloth({ cols: 8, rows: 5, length: 90, hoist: 50 });
    placeCloth(cloth, 0, 0, 1, 0.5);
    expect(cloth.x[8]).toBeCloseTo(90 * 0.22, 3);
    expect(cloth.y[5 * 9]).toBeCloseTo(25, 3);
  });

  it('is pushed by a passing pointer', () => {
    const cloth = createCloth({ cols: 8, rows: 5, length: 90, hoist: 50 });
    placeCloth(cloth, 0, 0);
    stepCloth(cloth, 1 / 60, env({ ox: 0, oy: 0, wind: 0, poke: { x: 45, y: 25, vx: 600, vy: 0, r: 40 } }));
    expect(cloth.z.some((z) => z > 0.5)).toBe(true);
  });

  it('follows the pointer: a hand sweeping down and left carries the cloth down and left', () => {
    const still = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55 });
    const swept = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55 });
    placeCloth(still, 0, 0);
    placeCloth(swept, 0, 0);
    const e = env({ ox: 0, oy: 0, wind: 0 });
    for (let k = 0; k < 6; k += 1) {
      stepCloth(still, 1 / 60, e);
      stepCloth(swept, 1 / 60, { ...e, poke: { x: 70, y: 28, vx: -500, vy: 700, r: 45 } });
    }
    const i = 3 * 13 + 9; // a node near the hand
    expect(swept.y[i]).toBeGreaterThan(still.y[i] + 1);
    expect(swept.x[i]).toBeLessThan(still.x[i] - 0.5);
  });

  it('leaves cloth beyond the reach of the hand alone', () => {
    const a = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55 });
    const b = createCloth({ cols: 12, rows: 7, length: 100, hoist: 55 });
    placeCloth(a, 0, 0);
    placeCloth(b, 0, 0);
    const e = env({ ox: 0, oy: 0, wind: 0 });
    stepCloth(a, 1 / 60, e);
    stepCloth(b, 1 / 60, { ...e, poke: { x: 300, y: 300, vx: 900, vy: 900, r: 45 } });
    expect(Array.from(b.x)).toEqual(Array.from(a.x));
    expect(Array.from(b.z)).toEqual(Array.from(a.z));
  });

  it('bends in a smooth curve under a hard, repeated sweep: no fold, no knot', () => {
    const cloth = createCloth({ cols: 16, rows: 9, length: 120, hoist: 66, seed: 2 });
    placeCloth(cloth, 0, 0);
    for (let k = 0; k < 90; k += 1) {
      const vy = k % 20 < 10 ? 900 : -900;
      stepCloth(cloth, 1 / 60, env({ ox: 0, oy: 0, gust: 1, poke: { x: 60 + (k % 30) * 2, y: 33, vx: -900, vy, r: 50 } }));
    }
    for (let k = 0; k < 30; k += 1) stepCloth(cloth, 1 / 60, env({ ox: 0, oy: 0, gust: 1 }));
    const { cols, rows, w, x, y, z } = cloth;
    let worst = 1;
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 1; c < cols; c += 1) {
        const i = r * w + c;
        const ax = x[i] - x[i - 1], ay = y[i] - y[i - 1], az = z[i] - z[i - 1];
        const bx = x[i + 1] - x[i], by = y[i + 1] - y[i], bz = z[i + 1] - z[i];
        const cos = (ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) || 1);
        worst = Math.min(worst, cos);
      }
    }
    expect(worst).toBeGreaterThan(0); // no segment turns back by more than 90°
    expect(cloth.z.every((d) => Math.abs(d) <= 120 * 0.35 + 1e-3)).toBe(true);
  });
});
