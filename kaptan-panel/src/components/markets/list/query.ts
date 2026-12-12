import type { MarketListSegment } from "@/lib/domain/markets";
import { defaultSort, isSortKey, sortOptions, type Chips, type SortKey } from "@/lib/markets/sort";

/**
 * A tab's view lives in the address, so a reload or a shared link keeps it: `?sira=yukselen&ara=koru&gorunum=harita
 * &kap=1&sende=1`. Defaults are left out; the heat map and KAPtan's chips are BIST's only. Pure.
 */
export type ListView = "liste" | "harita";

export interface ListQuery {
  sort: SortKey;
  text: string;
  view: ListView;
  chips: Chips;
}

const MAX_TEXT = 40;

export function parseListQuery(params: URLSearchParams, segment: MarketListSegment): ListQuery {
  const raw = params.get("sira");
  const sort = isSortKey(raw) && sortOptions(segment).includes(raw) ? raw : defaultSort(segment);
  const bist = segment === "bist";
  return {
    sort,
    text: (params.get("ara") ?? "").slice(0, MAX_TEXT),
    view: bist && params.get("gorunum") === "harita" ? "harita" : "liste",
    chips: { kap: bist && params.get("kap") === "1", held: bist && params.get("sende") === "1" },
  };
}

export function listQueryString(q: ListQuery, segment: MarketListSegment): string {
  const p = new URLSearchParams();
  if (q.sort !== defaultSort(segment)) p.set("sira", q.sort);
  if (q.text.trim()) p.set("ara", q.text.trim().slice(0, MAX_TEXT));
  if (segment === "bist") {
    if (q.view === "harita") p.set("gorunum", "harita");
    if (q.chips.kap) p.set("kap", "1");
    if (q.chips.held) p.set("sende", "1");
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
