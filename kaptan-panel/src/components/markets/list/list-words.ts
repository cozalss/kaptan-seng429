import type { MarketListSegment, MarketQuote } from "@/lib/domain/markets";
import { fmtFigurePct } from "@/lib/format";
import { fmtChangePct } from "@/lib/markets/format";
import { SORT_SENTENCE, type SortKey } from "@/lib/markets/sort";
import { possessive } from "@/components/story/turkish";

/** Piyasalar's sentences, from the numbers on screen only. Pure. */

export interface SegmentTab {
  segment: MarketListSegment;
  label: string;
  /** The word under 400 px (İzlediklerim becomes a star with its name for screen readers). */
  short: string;
}

export const SEGMENT_TABS: readonly SegmentTab[] = [
  { segment: "izlediklerim", label: "İzlediklerim", short: "★" },
  { segment: "bist", label: "BIST", short: "BIST" },
  { segment: "abd", label: "ABD", short: "ABD" },
  { segment: "kripto", label: "Kripto", short: "Kripto" },
  { segment: "doviz", label: "Döviz & altın", short: "Döviz, altın" },
];

const DAY = 86_400_000;
const OFFSET = 3 * 3_600_000;
const dayNo = (ms: number) => Math.floor((ms + OFFSET) / DAY);
const WEEKDAY = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"] as const;

/**
 * The page's one sentence, from BIST 100 in the strip: "Borsa açık; BIST 100 bugün %0,84 yukarıda.", "Borsa kapandı;
 * BIST 100 bugünü %0,84 aşağıda bitirdi.", "Borsa kapalı; BIST 100 cuma gününü %1,2 yukarıda bitirdi."
 */
export function pageSentence(xu100: MarketQuote | undefined, nowMs: number | null): string {
  const pct = xu100?.change_pct ?? null;
  if (!xu100 || xu100.price === null || pct === null || !xu100.as_of || nowMs === null) return "BIST, ABD, kripto, döviz ve altın: hepsi bir arada.";
  const flat = fmtChangePct(pct) === "%0,00";
  const amount = `${fmtFigurePct(Math.abs(pct) / 100)} ${pct > 0 ? "yukarıda" : "aşağıda"}`;
  if (xu100.market_state !== "closed") return `Borsa açık; BIST\u00a0100 bugün ${flat ? "dünle aynı yerde" : amount}.`;
  const move = flat ? "değişmeden" : amount;
  const ago = dayNo(nowMs) - dayNo(Date.parse(xu100.as_of));
  if (ago <= 0) return `Borsa kapandı; BIST\u00a0100 bugünü ${move} bitirdi.`;
  const day = ago === 1 ? "dünü" : `${WEEKDAY[new Date(Date.parse(xu100.as_of) + OFFSET).getUTCDay()] ?? ""} gününü`;
  return `Borsa kapalı; BIST\u00a0100 ${day} ${move} bitirdi.`;
}

/** Under the sentence, only with İzlediklerim: "İzlediklerinden 4’ü bugün yukarıda, 2’si aşağıda." */
export function watchLead(items: readonly MarketQuote[]): string | null {
  const priced = items.filter((q) => q.change_pct !== null && fmtChangePct(q.change_pct) !== "%0,00");
  if (items.length === 0) return null;
  const up = priced.filter((q) => (q.change_pct ?? 0) > 0).length;
  const down = priced.length - up;
  if (items.length > 1 && up === items.length) return "İzlediklerinin hepsi bugün yukarıda.";
  if (items.length > 1 && down === items.length) return "İzlediklerinin hepsi bugün aşağıda.";
  if (up === 0 && down === 0) return "İzlediklerin bugün yerinde duruyor.";
  if (up === 0) return `İzlediklerinden ${possessive(String(down))} bugün aşağıda.`;
  if (down === 0) return `İzlediklerinden ${possessive(String(up))} bugün yukarıda.`;
  return `İzlediklerinden ${possessive(String(up))} bugün yukarıda, ${possessive(String(down))} aşağıda.`;
}

const NOUN: Readonly<Record<MarketListSegment, string>> = { izlediklerim: "sembol", bist: "hisse", abd: "hisse", kripto: "kripto para", doviz: "sembol" };

/** "629 hisse ve 2 endeks · en çok işlem görene göre sıralı." (also the polite status after a sort or a filter). */
export function countSentence(segment: MarketListSegment, items: readonly MarketQuote[], sort: SortKey, filtered: boolean): string {
  const indices = items.filter((q) => q.segment === "endeks").length;
  const rest = items.length - indices;
  const what = indices > 0 && segment !== "izlediklerim" ? `${rest} ${NOUN[segment]} ve ${indices} endeks` : `${items.length} ${NOUN[segment]}`;
  return `${filtered ? `Aramana uyan ${what}` : what} · ${SORT_SENTENCE[sort]} sıralı.`;
}

const TABLE_NOUN: Readonly<Record<MarketListSegment, string>> = {
  izlediklerim: "İzlediklerin",
  bist: "BIST hisseleri",
  abd: "ABD hisseleri",
  kripto: "Kripto paralar",
  doviz: "Döviz ve altın",
};

/** The table's name: "BIST hisseleri, en çok işlem görene göre sıralı, 631 satır". */
export function tableLabel(segment: MarketListSegment, sort: SortKey, n: number, group?: string): string {
  return `${group ?? TABLE_NOUN[segment]}, ${SORT_SENTENCE[sort]} sıralı, ${n} satır`;
}

/** The filter's example words, per tab. */
export const FILTER_HINT: Readonly<Record<MarketListSegment, string>> = {
  izlediklerim: "Kod ya da ad",
  bist: "Kod ya da ad: THYAO, Aselsan…",
  abd: "Kod ya da ad: AAPL, Apple…",
  kripto: "Kod ya da ad: BTC, Bitcoin…",
  doviz: "Dolar, euro, altın…",
};

/** The filter's words where the examples do not fit (a phone). */
export const FILTER_HINT_SHORT = "Kod ya da ad";
