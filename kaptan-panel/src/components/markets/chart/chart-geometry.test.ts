import { chartGeometry } from "./chart-geometry";
import type { PlotBox } from "./chart-math";

const box: PlotBox = { w: 600, h: 240, padX: 6, padY: 14 };
const pts = (vs: number[]) => vs.map((v, i) => ({ t: `2026-12-11T10:${String(i).padStart(2, "0")}:00+03:00`, v }));

describe("the chart's drawing", () => {
  it("places every point inside the box and draws the line through them", () => {
    const g = chartGeometry(pts([100, 104, 98, 110]), { value: 100, kind: "start" }, box);
    expect(g.xy).toHaveLength(4);
    expect(g.xy.every((p) => p.x >= 6 && p.x <= 594 && p.y >= 14 && p.y <= 226)).toBe(true);
    expect(g.line.startsWith("M")).toBe(true);
  });

  it("hatches above the waterline where the line rose and below where it sank", () => {
    const g = chartGeometry(pts([100, 110, 90, 100]), { value: 100, kind: "start" }, box);
    expect(g.hatch.up).not.toBe("");
    expect(g.hatch.down).not.toBe("");
    expect(g.area.startsWith("M")).toBe(true);
  });

  it("labels the high, the low and the waterline in the gutter", () => {
    const g = chartGeometry(pts([100, 140, 60, 100]), { value: 100, kind: "prev_close" }, box);
    expect(g.ticks.map((t) => [t.value, t.water])).toEqual([
      [140, false],
      [60, false],
      [100, true],
    ]);
  });

  it("drops a scale label that would print over the waterline's", () => {
    const g = chartGeometry(pts([100, 101, 60]), { value: 100, kind: "start" }, box);
    expect(g.ticks.map((t) => t.value)).toEqual([60, 100]);
  });

  it("prints a flat line's single price once", () => {
    const g = chartGeometry(pts([50, 50]), null, box);
    expect(g.ticks.map((t) => t.value)).toEqual([50]);
    expect(g.waterY).toBeNull();
    expect(g.hatch).toEqual({ up: "", down: "" });
    expect(g.area).toBe("");
  });

  it("draws past a missing price: no NaN in the path, the labels or the points", () => {
    const g = chartGeometry(pts([100, Number.NaN, 104, 98]), { value: 100, kind: "start" }, box);
    expect(g.line).not.toMatch(/NaN/);
    expect(g.area).not.toMatch(/NaN/);
    expect(g.xy.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(g.ticks.every((t) => Number.isFinite(t.value) && Number.isFinite(t.y))).toBe(true);
  });
});
