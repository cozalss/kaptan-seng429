import { describe, expect, it } from "vitest";
import { sparkGeometry, withLast } from "./spark";

describe("a sparkline against its waterline", () => {
  it("keeps the waterline inside the scale, so a day wholly above it still shows where it started", () => {
    const geo = sparkGeometry([11, 12, 13], 10, 96, 28);
    expect(geo).not.toBeNull();
    // The waterline is the lowest value: drawn at the bottom inset.
    expect(geo?.waterY).toBeCloseTo(26);
    expect(geo?.line.startsWith("M")).toBe(true);
    expect(geo?.area.length).toBeGreaterThan(geo?.line.length ?? 0);
  });

  it("without a waterline the foot of the box is the line's floor", () => {
    expect(sparkGeometry([1, 2, 3], null, 96, 28)?.waterY).toBe(26);
  });

  it("draws nothing for fewer than two points or a flat line", () => {
    expect(sparkGeometry([5], 4, 96, 28)).toBeNull();
    expect(sparkGeometry([5, Number.NaN], 4, 96, 28)).toBeNull();
    expect(sparkGeometry([5, 5, 5], 5, 96, 28)).toBeNull();
  });

  it("adds the price shown now as the last point only when the line has not caught up", () => {
    expect(withLast([1, 2], 3)).toEqual([1, 2, 3]);
    expect(withLast([1, 2], 2)).toEqual([1, 2]);
    expect(withLast([1, 2], null)).toEqual([1, 2]);
    expect(withLast([], 3)).toEqual([]);
  });
});
