import type { HeatmapItem, HeatmapSector } from "@/lib/domain/markets";
import { fmtChangePct } from "@/lib/markets/format";
import { squarify } from "@/components/solo/treemap";

/**
 * The BIST heat map's geometry: sectors squarified by their market value, then each sector's shares inside it (under
 * a strip for the sector's name when there is room). Change sets the tone: up in the rise ink, down in the fall ink,
 * stronger with the size of the move (capped at 5 %). Pure, in pixels of the box it is given.
 */
export interface HeatTile extends HeatmapItem {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeatSectorBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Market-value-weighted change of the sector, in percent points. */
  change: number | null;
  /** Room for the name strip. */
  labelled: boolean;
  tiles: HeatTile[];
}

export const LABEL_H = 22;
const MIN_LABELLED_H = LABEL_H + 18;
const MIN_LABELLED_W = 64;
const FULL_TONE_PCT = 5;

/** The sector's move: each share weighs by its market value; shares without a change count for nothing. */
export function weightedChange(items: readonly HeatmapItem[]): number | null {
  let cap = 0;
  let sum = 0;
  for (const i of items) {
    if (i.change_pct === null) continue;
    cap += i.market_cap;
    sum += i.market_cap * i.change_pct;
  }
  return cap > 0 ? sum / cap : null;
}

export function layoutHeatmap(sectors: readonly HeatmapSector[], width: number, height: number): HeatSectorBox[] {
  const ordered = [...sectors]
    .map((s) => ({ ...s, items: [...s.items].sort((a, b) => b.market_cap - a.market_cap), total: s.items.reduce((n, i) => n + i.market_cap, 0) }))
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);
  return squarify(
    ordered.map((s) => s.total),
    width,
    height,
  ).map((r) => {
    const s = ordered[r.index] as (typeof ordered)[number];
    const labelled = r.h >= MIN_LABELLED_H && r.w >= MIN_LABELLED_W;
    const top = labelled ? LABEL_H : 0;
    const tiles = squarify(
      s.items.map((i) => i.market_cap),
      r.w,
      r.h - top,
    ).map((t) => ({ ...(s.items[t.index] as HeatmapItem), x: r.x + t.x, y: r.y + top + t.y, w: t.w, h: t.h }));
    return { name: s.name, x: r.x, y: r.y, w: r.w, h: r.h, change: weightedChange(s.items), labelled, tiles };
  });
}

/** Direction and strength (0–1) of a move, for the tile's tone. A move that prints as %0,00 is flat. */
export function heatTone(pct: number | null): { dir: "up" | "down" | "flat"; level: number } {
  if (pct === null || fmtChangePct(pct) === "%0,00") return { dir: "flat", level: 0 };
  return { dir: pct > 0 ? "up" : "down", level: Math.min(1, Math.abs(pct) / FULL_TONE_PCT) };
}

/** Does the tile have room for its code (and for its change below it)? */
export function tileRoom(t: Pick<HeatTile, "w" | "h">): "none" | "code" | "both" {
  if (t.w >= 64 && t.h >= 42) return "both";
  if (t.w >= 58 && t.h >= 22) return "code";
  return "none";
}
