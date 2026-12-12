import type { MarketListSegment, MarketQuote } from "@/lib/domain/markets";
import { foldTr } from "@/lib/company/fold";
import { displayName } from "./format";

/**
 * Sorting and filtering a tab, in the panel (the API sends the whole tab). Indices always stay on top of their
 * market; a missing value sorts last; the input is never changed. Pure.
 */
export const SORT_KEYS = ["islem", "yukselen", "dusen", "ad", "eklenis"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/** The words on the sort control (brief: Yükselenler / Düşenler / Hacim / A–Z). */
export const SORT_LABEL: Readonly<Record<SortKey, string>> = {
  islem: "Hacim",
  yukselen: "Yükselenler",
  dusen: "Düşenler",
  ad: "A–Z",
  eklenis: "Eklediğim sıra",
};

/** What each option means, for its title and the screen reader's sentence. */
export const SORT_SENTENCE: Readonly<Record<SortKey, string>> = {
  islem: "en çok işlem görene göre",
  yukselen: "en çok yükselene göre",
  dusen: "en çok düşene göre",
  ad: "ada göre",
  eklenis: "eklediğin sıraya göre",
};

export function isSortKey(v: string | null | undefined): v is SortKey {
  return (SORT_KEYS as readonly string[]).includes(v ?? "");
}

export function sortOptions(segment: MarketListSegment): SortKey[] {
  return segment === "izlediklerim" ? ["eklenis", "yukselen", "dusen", "ad"] : ["islem", "yukselen", "dusen", "ad"];
}

export function defaultSort(segment: MarketListSegment): SortKey {
  if (segment === "izlediklerim") return "eklenis";
  return segment === "doviz" ? "ad" : "islem";
}

const collator = new Intl.Collator("tr", { sensitivity: "base" });

/** Descending by a number, nulls last. */
const desc = (pick: (x: MarketQuote) => number | null) => (a: MarketQuote, b: MarketQuote) => {
  const x = pick(a);
  const y = pick(b);
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return y - x;
};
const asc = (pick: (x: MarketQuote) => number | null) => (a: MarketQuote, b: MarketQuote) => {
  const x = pick(a);
  const y = pick(b);
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return x - y;
};

const COMPARE: Readonly<Record<Exclude<SortKey, "eklenis">, (a: MarketQuote, b: MarketQuote) => number>> = {
  islem: desc((x) => x.turnover),
  yukselen: desc((x) => x.change_pct),
  dusen: asc((x) => x.change_pct),
  ad: (a, b) => collator.compare(displayName(a.name), displayName(b.name)),
};

export function sortQuotes(items: readonly MarketQuote[], key: SortKey): MarketQuote[] {
  const indices = items.filter((x) => x.segment === "endeks");
  const rest = items.filter((x) => x.segment !== "endeks");
  if (key === "eklenis") return [...indices, ...rest];
  const cmp = COMPARE[key];
  // Array.prototype.sort is stable: equal rows keep the API's order.
  return [...indices, ...[...rest].sort(cmp)];
}

/** Code start, or the start of any word of the name ("celik" finds "KORU ÇELİK", "ışık" finds "ISIKL"). */
export function filterQuotes(items: readonly MarketQuote[], text: string): readonly MarketQuote[] {
  const key = foldTr(text);
  if (!key) return items;
  return items.filter((x) => {
    if (foldTr(x.code).startsWith(key)) return true;
    const name = foldTr(x.name);
    return name.startsWith(key) || name.split(" ").some((w) => w.startsWith(key));
  });
}

export interface Chips {
  /** "Bugün KAP’a duyuru verenler". */
  kap: boolean;
  /** "Sende olanlar". */
  held: boolean;
}

export function applyChips(items: readonly MarketQuote[], chips: Chips): readonly MarketQuote[] {
  if (!chips.kap && !chips.held) return items;
  return items.filter((x) => (!chips.kap || (x.kaptan?.kap_today ?? 0) > 0) && (!chips.held || x.kaptan?.held === true));
}
