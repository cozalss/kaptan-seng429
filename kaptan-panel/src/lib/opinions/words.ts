import type { Consensus, ConsensusSource, Opinion, OpinionChange, OpinionRating, OpinionSource } from "@/lib/domain/opinions";
import type { MarketCurrency } from "@/lib/domain/markets";
import { fmtDate, NBSP } from "@/lib/format";
import { possessive } from "@/components/story/turkish";

/**
 * "Kurumlar ne diyor?" in words. Every sentence is built from the fields with a fixed template; nothing paraphrases a
 * report. A target is a forecast, never a promise: today's price is measured against it as "hedefe uzaklık", never as
 * a gain. Pure.
 */

const UNIT: Readonly<Record<MarketCurrency, string>> = { TRY: "₺", USD: "$" };
/** Suffixes after the unit, read aloud ("lira", "dolar"): ablative, dative, locative. */
const SUFFIX: Readonly<Record<MarketCurrency, { from: string; to: string; at: string }>> = {
  TRY: { from: "dan", to: "ya", at: "da" },
  USD: { from: "dan", to: "a", at: "da" },
};
const money2 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1.234,50 ₺", "182,40 $"; "—" when unknown. */
export function fmtMoney(n: number | null, currency: MarketCurrency): string {
  if (n === null || !Number.isFinite(n)) return "—";
  return `${money2.format(n)}${NBSP}${UNIT[currency]}`;
}

/** "4 Kasım 2026" for a plain day ("2026-11-04"). Noon UTC keeps the day the same in Istanbul. */
export function fmtOpinionDate(day: string): string {
  return fmtDate(`${day}T12:00:00Z`);
}

const SOURCE_NAME: Readonly<Record<OpinionSource | ConsensusSource, string>> = {
  isyatirim: "İş Yatırım takip listesi",
  hedeffiyat: "hedeffiyat.com.tr",
  yahoo: "Yahoo Finance",
};

export function sourceName(source: OpinionSource | ConsensusSource): string {
  return SOURCE_NAME[source];
}

const BETTER = "kurum bu hissenin borsanın genelinden iyi gideceğini düşünüyor";
const ALIKE = "kurum bu hissenin borsanın geneliyle benzer gideceğini düşünüyor";
const WORSE = "kurum bu hissenin borsanın genelinden kötü gideceğini düşünüyor";

/** Labels that compare the share with the market, by their letters only ("Endeks Üstü Getiri" → "endeksustugetiri"). */
const RELATIVE: Readonly<Record<string, string>> = {
  endeksustugetiri: BETTER,
  endeksustu: BETTER,
  outperform: BETTER,
  overweight: BETTER,
  marketoutperform: BETTER,
  sectoroutperform: BETTER,
  endekseparalel: ALIKE,
  endeksileparalel: ALIKE,
  equalweight: ALIKE,
  marketperform: ALIKE,
  sectorperform: ALIKE,
  inline: ALIKE,
  endeksaltigetiri: WORSE,
  endeksalti: WORSE,
  underperform: WORSE,
  underweight: WORSE,
  sectorunderperform: WORSE,
};

const BY_CLASS: Readonly<Record<OpinionRating, string>> = {
  olumlu: "kurum bu hissenin fiyatının yükseleceğini düşünüyor",
  notr: "kurum belirgin bir yön beklemiyor",
  olumsuz: "kurum bu hissenin fiyatının düşeceğini düşünüyor",
  gorus_yok: "kurum şu an bir görüş bildirmiyor",
};

const letters = (raw: string) =>
  raw
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z]/g, "");

/** The plain meaning of an institution's label: by the label when it compares with the market, else by its class. */
export function ratingGloss(raw: string, rating: OpinionRating): string {
  if (rating === "gorus_yok") return BY_CLASS.gorus_yok;
  return RELATIVE[letters(raw)] ?? BY_CLASS[rating];
}

const CHANGE_WORD: Readonly<Record<OpinionChange, string>> = { up: "Yükseltti", down: "Düşürdü", init: "İlk görüşü", same: "Değiştirmedi" };

export function changeWord(change: OpinionChange | null): string | null {
  return change ? CHANGE_WORD[change] : null;
}

/** "Bugünkü fiyat hedefin %32 altında." — today's price measured against the target, in whole percent. */
export function distanceSentence(price: number | null, target: number | null): string | null {
  if (price === null || target === null || !(target > 0) || !Number.isFinite(price)) return null;
  const pct = Math.round((Math.abs(price - target) / target) * 100);
  if (pct === 0) return "Bugünkü fiyat hedefe çok yakın.";
  return `Bugünkü fiyat hedefin %${pct} ${price < target ? "altında" : "üstünde"}.`;
}

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

/** Whole months from a day ("2026-11-04") to now, counted on Istanbul's calendar. */
export function monthsSince(day: string, nowMs: number): number {
  const [y1, m1, d1] = day.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = ymd.format(new Date(nowMs)).split("-").map(Number) as [number, number, number];
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  return Math.max(0, months);
}

const OLD_MONTHS = 12;

/** Older than a year (or flagged old by the server): shown muted, with its age. */
export function isOld(o: Pick<Opinion, "date" | "old">, nowMs: number): boolean {
  return o.old || monthsSince(o.date, nowMs) >= OLD_MONTHS;
}

export function ageNote(o: Pick<Opinion, "date" | "old">, nowMs: number): string | null {
  if (!isOld(o, nowMs)) return null;
  return `Bu görüş ${monthsSince(o.date, nowMs)} ay önce verildi; kurum yenilememiş olabilir.`;
}

const quoted = (s: string) => `“${s}”`;

/**
 * The fixed template (research §6.3), used by the test double and when a row arrives without its sentence:
 * "Misal Yatırım hedefini 41,20 ₺’dan 46,50 ₺’ya yükseltti; görüşü “AL”."
 */
export function templateSummary(o: Opinion): string {
  const who = o.institution;
  const raw = quoted(o.rating_raw);
  const m = (n: number) => fmtMoney(n, o.currency);
  const sfx = SUFFIX[o.currency];
  const relabelled = o.prior_rating_raw !== null && o.prior_rating_raw !== o.rating_raw;
  if (o.rating === "gorus_yok") return `${who} bu hisse için şu an görüş bildirmiyor (${raw}).`;
  if (o.change === "init") return o.target === null ? `${who} ilk görüşünü verdi: ${raw}.` : `${who} ilk görüşünü verdi: ${raw}, hedef ${m(o.target)}.`;
  if (o.target !== null && o.prior_target !== null && o.prior_target !== o.target) {
    const verb = o.target > o.prior_target ? "yükseltti" : "indirdi";
    const label = relabelled ? `görüşünü ${quoted(o.prior_rating_raw as string)} yerine ${raw} yaptı` : `görüşü ${raw}`;
    return `${who} hedefini ${m(o.prior_target)}’${sfx.from} ${m(o.target)}’${sfx.to} ${verb}; ${label}.`;
  }
  if (relabelled) {
    const head = `${who} görüşünü ${quoted(o.prior_rating_raw as string)} yerine ${raw} yaptı`;
    return o.target === null ? `${head}.` : `${head}; hedef ${m(o.target)}.`;
  }
  if (o.target === null) return `${who} görüşü ${raw}; hedef fiyat vermedi.`;
  return `${who} hedefini ${m(o.target)}’${sfx.at} tuttu; görüşü ${raw}.`;
}

/** The sentence without a trailing "(5 Kasım 2026; o gün …)" note: the row prints the date and that day's price itself. */
export function summaryHead(summary: string): string {
  return summary.replace(/\s*\((?=[^()]*\d{4})[^()]*\)\s*$/u, "").trim();
}

/** The row's headline: the server's sentence, or the same template when it sent none. */
export function summaryOf(o: Opinion): string {
  const s = summaryHead(o.summary_tr);
  return s ? s : templateSummary(o);
}

const CLASS_WORD = [
  ["positive", "olumlu"],
  ["neutral", "nötr"],
  ["negative", "olumsuz"],
] as const;

function countsSentence(c: Consensus): string {
  if (c.count === 0) return "Bu kaynakta görüş sayısı yok.";
  const said = CLASS_WORD.filter(([k]) => c[k] > 0).map(([k, w]) => `${possessive(String(c[k]))} ${w}`);
  const none = CLASS_WORD.filter(([k]) => c[k] === 0).map(([, w]) => w);
  if (said.length === 0) return `${c.count} kurum; görüşlerin dağılımı verilmemiş.`;
  const head = `${c.count} kurumdan ${said.join(", ")}`;
  return none.length === 0 ? `${head}.` : `${head}; ${none.join(" ve ")} yok.`;
}

function targetsSentence(c: Consensus): string | null {
  if (c.target_mid === null) return null;
  const m = (n: number) => fmtMoney(n, c.currency);
  const ends = c.target_low !== null && c.target_high !== null ? ` (en düşük ${m(c.target_low)}, en yüksek ${m(c.target_high)})` : "";
  return `Hedeflerin ortası ${m(c.target_mid)}${ends}.`;
}

/** One source's consensus in three short sentences (research §6.4). Sources are never averaged together. */
export function consensusSentence(c: Consensus): { counts: string; targets: string | null; source: string } {
  return { counts: countsSentence(c), targets: targetsSentence(c), source: `Kaynak: ${sourceName(c.source)}, ${fmtOpinionDate(c.as_of)}.` };
}
