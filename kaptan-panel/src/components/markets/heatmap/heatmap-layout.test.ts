import { describe, expect, it } from "vitest";
import type { HeatmapSector } from "@/lib/domain/markets";
import { heatTone, layoutHeatmap, tileRoom, weightedChange, LABEL_H } from "./heatmap-layout";

const sectors: HeatmapSector[] = [
  { name: "Banka", items: [{ code: "FRZBN", name: "FARAZİ BANKA A.Ş.", market_cap: 600, change_pct: 2 }, { code: "FRZBA", name: "B", market_cap: 200, change_pct: -2 }] },
  { name: "Enerji", items: [{ code: "ORNEK", name: "MİSAL ENERJİ A.Ş.", market_cap: 200, change_pct: null }] },
  { name: "Boş", items: [] },
];

describe("the heat map's geometry", () => {
  it("sectors by market value, each share inside its sector, the areas true to the values", () => {
    const boxes = layoutHeatmap(sectors, 1000, 500);
    expect(boxes.map((b) => b.name)).toEqual(["Banka", "Enerji"]);
    const [bank, energy] = boxes;
    expect(((bank?.w ?? 0) * (bank?.h ?? 0)) / (1000 * 500)).toBeCloseTo(0.8, 5);
    expect(bank?.labelled).toBe(true);
    for (const t of bank?.tiles ?? []) {
      expect(t.x).toBeGreaterThanOrEqual(bank?.x ?? 0);
      expect(t.y).toBeGreaterThanOrEqual((bank?.y ?? 0) + LABEL_H);
      expect(t.x + t.w).toBeLessThanOrEqual((bank?.x ?? 0) + (bank?.w ?? 0) + 1e-6);
    }
    const tileArea = (bank?.tiles ?? []).reduce((n, t) => n + t.w * t.h, 0);
    expect(tileArea).toBeCloseTo((bank?.w ?? 0) * ((bank?.h ?? 0) - LABEL_H), 3);
    expect(energy?.tiles[0]?.code).toBe("ORNEK");
  });

  it("a sector too small for its name gives the whole box to its shares", () => {
    const [, small] = layoutHeatmap([{ name: "Büyük", items: [{ code: "A", name: "A", market_cap: 990, change_pct: 1 }] }, { name: "Küçük", items: [{ code: "B", name: "B", market_cap: 10, change_pct: 1 }] }], 300, 200);
    expect(small?.labelled).toBe(false);
    expect(small?.tiles[0]?.y).toBe(small?.y);
  });

  it("the sector's move weighs each share by its value", () => {
    expect(weightedChange(sectors[0]?.items ?? [])).toBeCloseTo(1, 5);
    expect(weightedChange(sectors[1]?.items ?? [])).toBeNull();
  });

  it("tone: direction and strength, capped at 5 %; room for words by tile size", () => {
    expect(heatTone(2.5)).toEqual({ dir: "up", level: 0.5 });
    expect(heatTone(-9)).toEqual({ dir: "down", level: 1 });
    expect(heatTone(0.001)).toEqual({ dir: "flat", level: 0 });
    expect(heatTone(null)).toEqual({ dir: "flat", level: 0 });
    expect(tileRoom({ w: 80, h: 50 })).toBe("both");
    expect(tileRoom({ w: 60, h: 30 })).toBe("code");
    expect(tileRoom({ w: 20, h: 20 })).toBe("none");
  });
});
