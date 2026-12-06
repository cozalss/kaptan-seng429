import { describe, expect, it } from 'vitest';
import {
  INK,
  bloomStepRadius,
  bloomedArea,
  decayFactor,
  dropAreaFor,
  dropEddies,
  frameInterval,
  gridSize,
  idleDropPoint,
  shouldPrintStatic,
  strokeFeed,
  toUv,
} from './ink-math.js';

describe('gridSize', () => {
  it('scales the CSS box and keeps the aspect', () => {
    expect(gridSize(1440, 900, 0.5, 1024)).toEqual({ width: 720, height: 450 });
  });

  it('caps the long side and never returns an empty grid', () => {
    expect(gridSize(4000, 1000, 0.5, 512)).toEqual({ width: 512, height: 128 });
    expect(gridSize(0, 0, 0.5, 512)).toEqual({ width: 1, height: 1 });
  });
});

describe('bloomedArea / bloomStepRadius', () => {
  it('grows from nothing toward the whole drop and never past it', () => {
    expect(bloomedArea(0, 0.02, 1)).toBe(0);
    expect(bloomedArea(1, 0.02, 1)).toBeCloseTo(0.02 * (1 - Math.exp(-1)));
    expect(bloomedArea(100, 0.02, 1)).toBeCloseTo(0.02);
  });

  it('pushes a disc whose area is the ink that came out this frame', () => {
    const r = bloomStepRadius(0.5, 0.516, 0.02, 1);
    const area = bloomedArea(0.516, 0.02, 1) - bloomedArea(0.5, 0.02, 1);
    expect(Math.PI * r * r).toBeCloseTo(area, 10);
  });

  it('slows down as the bloom ends, and is zero for a stalled clock', () => {
    expect(bloomStepRadius(0, 0.016, 0.02, 1)).toBeGreaterThan(bloomStepRadius(3, 3.016, 0.02, 1));
    expect(bloomStepRadius(1, 1, 0.02, 1)).toBe(0);
    expect(bloomStepRadius(2, 1, 0.02, 1)).toBe(0);
  });
});

describe('decayFactor', () => {
  it('halves the ink once per half-life, whatever the frame rate', () => {
    expect(decayFactor(4, 4)).toBeCloseTo(0.5);
    expect(decayFactor(1 / 30, 4) ** 120).toBeCloseTo(0.5);
    expect(decayFactor(0, 4)).toBe(1);
  });
});

describe('frameInterval', () => {
  it('runs at full rate while the ink still moves, 30 fps while it dries, then stops', () => {
    expect(frameInterval(0)).toBeCloseTo(1000 / 60);
    expect(frameInterval(INK.activeMs - 1)).toBeCloseTo(1000 / 60);
    expect(frameInterval(INK.activeMs + 1)).toBeCloseTo(1000 / 30);
    expect(frameInterval(INK.settleMs + 1)).toBe(Infinity);
  });
});

describe('strokeFeed', () => {
  it('feeds more ink the faster the brush moves, capped at 1', () => {
    expect(strokeFeed(0, 0, 16)).toBe(0);
    const slow = strokeFeed(4, 0, 16);
    const fast = strokeFeed(30, 0, 16);
    expect(fast).toBeGreaterThan(slow);
    expect(strokeFeed(4000, 0, 16)).toBe(1);
  });

  it('ignores a jitter below the threshold and a zero time step', () => {
    expect(strokeFeed(0.2, 0, 16)).toBe(0);
    expect(strokeFeed(20, 0, 0)).toBe(0);
  });
});

describe('toUv', () => {
  it('maps a client point to texture space (y up)', () => {
    const rect = { left: 100, top: 50, width: 200, height: 100 };
    expect(toUv(100, 50, rect)).toEqual({ x: 0, y: 1 });
    expect(toUv(200, 100, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(toUv(300, 150, rect)).toEqual({ x: 1, y: 0 });
  });

  it('survives an empty box', () => {
    expect(toUv(0, 0, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 1 });
  });
});

describe('idleDropPoint', () => {
  it('lands in the open margin beside the title on wide pages', () => {
    const p = idleDropPoint(1440, 1100);
    expect(p.x).toBeGreaterThan(0.7);
    expect(p.y).toBeGreaterThan(0.5);
  });

  it('lands low and off-centre on narrow screens, clear of the call to action and the end mark', () => {
    const p = idleDropPoint(375, 1300);
    expect(p.x).toBeLessThan(0.4);
    expect(p.y).toBeLessThan(0.25);
    expect(p.y).toBeGreaterThan(0.1);
  });
});

describe('dropEddies', () => {
  it('is deterministic for a seed and gives a few bounded kicks around the drop', () => {
    const a = dropEddies(7);
    expect(dropEddies(7)).toEqual(a);
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(a.length).toBeLessThanOrEqual(6);
    a.forEach(({ dx, dy, fx, fy }) => {
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(INK.eddyReach + 1e-9);
      expect(Math.hypot(fx, fy)).toBeLessThanOrEqual(INK.eddyForce + 1e-9);
    });
  });

  it('differs between seeds', () => {
    expect(dropEddies(1)).not.toEqual(dropEddies(2));
  });
});

describe('shouldPrintStatic', () => {
  const base = { reducedMotion: false, saveData: false, deviceMemory: 8, cores: 8 };

  it('runs live on a capable device', () => {
    expect(shouldPrintStatic(base)).toBe(false);
  });

  it('prints the still bloom for reduced motion, save-data and low-power devices', () => {
    expect(shouldPrintStatic({ ...base, reducedMotion: true })).toBe(true);
    expect(shouldPrintStatic({ ...base, saveData: true })).toBe(true);
    expect(shouldPrintStatic({ ...base, deviceMemory: 1 })).toBe(true);
    expect(shouldPrintStatic({ ...base, cores: 2 })).toBe(true);
  });

  it('treats unknown memory and cores as capable', () => {
    expect(shouldPrintStatic({ reducedMotion: false, saveData: false })).toBe(false);
  });
});

describe('dropAreaFor', () => {
  it('keeps the drop on a landscape page and shrinks it on a tall, narrow one', () => {
    expect(dropAreaFor(0.02, 1440, 1050)).toBe(0.02);
    expect(dropAreaFor(0.02, 375, 1500)).toBeCloseTo(0.005);
    expect(dropAreaFor(0.02, 0, 0)).toBe(0.02);
  });
});
