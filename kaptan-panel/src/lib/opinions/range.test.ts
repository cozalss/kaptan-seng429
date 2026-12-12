import { rangeMarks } from "./range";

describe("rangeMarks", () => {
  it("places the targets and today's price on one ruler, with a margin at both ends", () => {
    expect(rangeMarks(300, 400, 500, 400)).toEqual({ low: 5, mid: 50, high: 95, today: 50 });
  });
  it("stretches the ruler when today's price lies outside the targets", () => {
    const m = rangeMarks(300, 400, 500, 200);
    expect(m?.today).toBe(5);
    expect(m?.high).toBe(95);
    expect(m?.low).toBeCloseTo(35);
  });
  it("draws nothing without both ends, and leaves out what is missing", () => {
    expect(rangeMarks(null, 400, 500, 400)).toBeNull();
    expect(rangeMarks(500, 400, 500, 400)).toBeNull();
    expect(rangeMarks(300, null, 500, null)).toEqual({ low: 5, mid: null, high: 95, today: null });
  });
});
