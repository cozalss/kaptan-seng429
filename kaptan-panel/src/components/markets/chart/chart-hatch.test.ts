import { calmHatch, HATCH_GAP, lineAt } from "./chart-hatch";

const strokes = (d: string) => (d.match(/M/g) ?? []).length;

describe("the chart's calm fill", () => {
  it("reads the line's height between its points", () => {
    const xy = [
      { x: 0, y: 100 },
      { x: 100, y: 0 },
    ];
    expect(lineAt(xy, 50)).toBe(50);
    expect(lineAt(xy, -1)).toBeNull();
    expect(lineAt(xy, 101)).toBeNull();
    expect(lineAt([{ x: 5, y: 7 }, { x: 5, y: 9 }], 5)).toBe(7);
  });

  it("draws one evenly spaced stroke per gap, never crossed, on the side the line stands", () => {
    const above = calmHatch(
      [
        { x: 0, y: 10 },
        { x: 180, y: 10 },
      ],
      100,
    );
    expect(above.down).toBe("");
    expect(strokes(above.up)).toBe(180 / HATCH_GAP + 1);
    const below = calmHatch(
      [
        { x: 0, y: 190 },
        { x: 90, y: 190 },
      ],
      100,
    );
    expect(below.up).toBe("");
    expect(strokes(below.down)).toBe(90 / HATCH_GAP + 1);
  });

  it("stops short of the waterline and leaves out specks near it", () => {
    const h = calmHatch(
      [
        { x: 0, y: 99 },
        { x: 18, y: 99 },
      ],
      100,
    );
    expect(h).toEqual({ up: "", down: "" });
    const one = calmHatch(
      [
        { x: 0, y: 50 },
        { x: 1, y: 50 },
      ],
      100,
    );
    expect(one.up).toMatch(/^M0\.0 50\.0L-7\.8 98\.5$/);
  });

  it("draws nothing for fewer than two points", () => {
    expect(calmHatch([{ x: 0, y: 0 }], 10)).toEqual({ up: "", down: "" });
    expect(calmHatch([], 10)).toEqual({ up: "", down: "" });
  });
});
