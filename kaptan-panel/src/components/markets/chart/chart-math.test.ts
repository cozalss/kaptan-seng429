import { chartBaseline, changeBetween, clusterByGap, indexAtFraction, plotX, plotY, stepIndex, yDomain, type PlotBox } from "./chart-math";

const box: PlotBox = { w: 640, h: 240, padX: 8, padY: 12 };
const pts = (vs: number[]) => vs.map((v, i) => ({ t: `2026-12-11T${String(10 + i).padStart(2, "0")}:00:00+03:00`, v }));

describe("the waterline a chart is read against", () => {
  it("is yesterday's close on the 1-day range when the API knows it", () => {
    expect(chartBaseline("1g", 309.5, pts([310, 312]))).toEqual({ value: 309.5, kind: "prev_close" });
  });

  it("is the range's first price on every longer range, even with a previous close", () => {
    expect(chartBaseline("1h", 309.5, pts([300, 312]))).toEqual({ value: 300, kind: "start" });
  });

  it("falls back to the first price on 1G when there is no usable previous close", () => {
    expect(chartBaseline("1g", null, pts([300, 312]))).toEqual({ value: 300, kind: "start" });
    expect(chartBaseline("1g", 0, pts([300, 312]))).toEqual({ value: 300, kind: "start" });
  });

  it("is missing when there is nothing to read against", () => {
    expect(chartBaseline("1a", null, [])).toBeNull();
  });
});

describe("the vertical scale", () => {
  it("keeps the waterline in view and leaves air above and below the line", () => {
    const [lo, hi] = yDomain([100, 110], 95);
    expect(lo).toBeLessThan(95);
    expect(hi).toBeGreaterThan(110);
  });

  it("ignores a missing price (NaN, Infinity) instead of breaking the scale", () => {
    const [lo, hi] = yDomain([100, Number.NaN, 110, Number.POSITIVE_INFINITY], null);
    expect(Number.isFinite(lo) && Number.isFinite(hi)).toBe(true);
    expect(lo).toBeLessThan(100);
    expect(hi).toBeGreaterThan(110);
    const [a, b] = yDomain([Number.NaN], Number.NaN);
    expect(Number.isFinite(a) && Number.isFinite(b) && b > a).toBe(true);
  });

  it("gives a flat line a small band around its value instead of dividing by zero", () => {
    const [lo, hi] = yDomain([50, 50], 50);
    expect(lo).toBeLessThan(50);
    expect(hi).toBeGreaterThan(50);
    expect(Number.isFinite(lo) && Number.isFinite(hi)).toBe(true);
  });

  it("still works for a zero price (a flat zero line)", () => {
    const [lo, hi] = yDomain([0, 0], null);
    expect(hi - lo).toBeGreaterThan(0);
  });
});

describe("plot coordinates", () => {
  it("spreads the points evenly between the side paddings", () => {
    expect(plotX(0, 5, box)).toBe(8);
    expect(plotX(4, 5, box)).toBe(632);
    expect(plotX(2, 5, box)).toBe(320);
  });

  it("puts a lone point at the left padding", () => {
    expect(plotX(0, 1, box)).toBe(8);
  });

  it("draws higher prices nearer the top", () => {
    expect(plotY(110, [100, 110], box)).toBe(12);
    expect(plotY(100, [100, 110], box)).toBe(228);
    expect(plotY(105, [100, 110], box)).toBeCloseTo(120);
  });
});

describe("pointer to point", () => {
  it("snaps a pointer to the nearest point", () => {
    expect(indexAtFraction(0, 5, box)).toBe(0);
    expect(indexAtFraction(1, 5, box)).toBe(4);
    expect(indexAtFraction(0.5, 5, box)).toBe(2);
    expect(indexAtFraction(0.6, 5, box)).toBe(2);
    expect(indexAtFraction(0.65, 5, box)).toBe(3);
  });

  it("clamps outside the plot and handles tiny series", () => {
    expect(indexAtFraction(-0.2, 5, box)).toBe(0);
    expect(indexAtFraction(1.4, 5, box)).toBe(4);
    expect(indexAtFraction(0.7, 1, box)).toBe(0);
    expect(indexAtFraction(0.7, 0, box)).toBeNull();
  });
});

describe("keys on the price line", () => {
  it("moves one point with the arrows, ten with the page keys, to the ends with Home and End", () => {
    expect(stepIndex("ArrowLeft", 5, 20)).toBe(4);
    expect(stepIndex("ArrowRight", 5, 20)).toBe(6);
    expect(stepIndex("ArrowDown", 5, 20)).toBe(4);
    expect(stepIndex("ArrowUp", 5, 20)).toBe(6);
    expect(stepIndex("PageDown", 15, 20)).toBe(5);
    expect(stepIndex("PageUp", 5, 20)).toBe(15);
    expect(stepIndex("Home", 5, 20)).toBe(0);
    expect(stepIndex("End", 5, 20)).toBe(19);
  });

  it("starts from the latest point when nothing is picked yet", () => {
    expect(stepIndex("ArrowLeft", null, 20)).toBe(18);
    expect(stepIndex("ArrowRight", null, 20)).toBe(19);
  });

  it("stays inside the line", () => {
    expect(stepIndex("ArrowLeft", 0, 20)).toBe(0);
    expect(stepIndex("PageUp", 15, 20)).toBe(19);
    expect(stepIndex("PageDown", 3, 20)).toBe(0);
  });

  it("ignores other keys and empty lines", () => {
    expect(stepIndex("a", 3, 20)).toBeNull();
    expect(stepIndex("ArrowLeft", null, 0)).toBeNull();
  });
});

describe("change between two prices", () => {
  it("gives the amount and the ratio", () => {
    expect(changeBetween(200, 210)).toEqual({ abs: 10, ratio: 0.05 });
    expect(changeBetween(200, 190)).toEqual({ abs: -10, ratio: -0.05 });
  });

  it("refuses when the start is missing or not a positive price", () => {
    expect(changeBetween(null, 210)).toBeNull();
    expect(changeBetween(0, 210)).toBeNull();
    expect(changeBetween(-3, 210)).toBeNull();
    expect(changeBetween(200, null)).toBeNull();
    expect(changeBetween(200, Number.NaN)).toBeNull();
  });
});

describe("markers that would sit on top of each other", () => {
  it("are grouped when closer than the gap", () => {
    expect(clusterByGap([10, 20, 200, 205, 400], 44)).toEqual([[0, 1], [2, 3], [4]]);
  });

  it("keeps each marker alone when they are apart, in x order", () => {
    expect(clusterByGap([300, 10, 100], 44)).toEqual([[1], [2], [0]]);
  });

  it("starts a new group once the gap from the group's first marker is reached", () => {
    expect(clusterByGap([0, 30, 60, 90], 44)).toEqual([[0, 1], [2, 3]]);
  });

  it("is empty for no markers", () => {
    expect(clusterByGap([], 44)).toEqual([]);
  });
});
