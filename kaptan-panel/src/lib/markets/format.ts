import type { MarketCurrency, MarketQuote, MarketSegment } from "@/lib/domain/markets";
import { NBSP } from "@/lib/format";
import { titleTr } from "@/lib/solo/words";

/**
 * Piyasalar's numbers, one rule each (the design spec §6): decimal comma and thousands dot; the unit after the number
 * ("312,75 ₺", "182,40 $"); an index is points with no unit; % before the number with the sign always written
 * ("+%1,05", "−%0,85", "%0,00"); big amounts in words ("4,2 milyar ₺"). A missing value is "—", never 0. Pure.
 */
type Priced = Pick<MarketQuote, "segment" | "code" | "currency" | "price">;

const UNIT: Readonly<Record<MarketCurrency, string>> = { TRY: "₺", USD: "$" };
const MINUS = "−";
const SMALL_SIGNIFICANT = 4;

const fmtCache = new Map<number, Intl.NumberFormat>();
function fixed(digits: number): Intl.NumberFormat {
  let f = fmtCache.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    fmtCache.set(digits, f);
  }
  return f;
}
const smallFmt = new Intl.NumberFormat("tr-TR", { maximumSignificantDigits: SMALL_SIGNIFICANT });

/** Fraction digits for a price: 2, or enough for four significant digits under one (0,00003232). */
export function priceDigits(abs: number): number {
  if (abs >= 1 || abs === 0) return 2;
  return Math.max(2, SMALL_SIGNIFICANT - 1 - Math.floor(Math.log10(abs)));
}

/** A currency rate (Dolar, Euro, Sterlin) gets 4 decimals on its own page; gold and everything else 2. */
const isRate = (q: Pick<Priced, "segment" | "code">) => q.segment === "doviz" && q.code !== "ALTIN" && q.code !== "ONS";

/** The number, its decimals and its unit: what the rolling digits need. Null price → null. */
export function priceParts(q: Priced, detail = false): { n: number; digits: number; suffix: string } | null {
  if (q.price === null) return null;
  const digits = detail && isRate(q) ? 4 : priceDigits(Math.abs(q.price));
  const suffix = q.segment === "endeks" ? "" : `${NBSP}${UNIT[q.currency]}`;
  return { n: q.price, digits, suffix };
}

/** "312,75 ₺", "0,00003232 $", "10.842,31" (an index), "—" (no price). `detail`: a currency rate to 4 decimals. */
export function fmtQuotePrice(q: Priced, detail = false): string {
  const p = priceParts(q, detail);
  if (!p) return "—";
  return `${fixed(p.digits).format(p.n)}${p.suffix}`;
}

/** Percent points with the sign: "+%1,05", "−%0,85", "%0,00" (two decimals, so a column lines up). */
export function fmtChangePct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  const body = fixed(2).format(Math.abs(pct));
  if (body === "0,00") return "%0,00";
  return `${pct > 0 ? "+" : MINUS}%${body}`;
}

/** A move in money: "+3,25 ₺", "−0,42 $", a tiny coin's move to four significant digits. */
export function fmtChange(change: number, currency: MarketCurrency): string {
  const abs = Math.abs(change);
  const body = abs > 0 && abs < 0.01 ? smallFmt.format(abs) : fixed(2).format(abs);
  const sign = body === "0,00" ? "" : change > 0 ? "+" : change < 0 ? MINUS : "";
  return `${sign}${body}${NBSP}${UNIT[currency]}`;
}

const SCALES: ReadonlyArray<readonly [number, string]> = [
  [1e12, "trilyon"],
  [1e9, "milyar"],
  [1e6, "milyon"],
  [1e3, "bin"],
];

/** "4,2 milyar ₺", "812 milyon ₺", "96 bin ₺": one decimal under ten, none above. */
export function fmtBigMoney(n: number | null, currency: MarketCurrency): string {
  if (n === null || !Number.isFinite(n)) return "—";
  const unit = `${NBSP}${UNIT[currency]}`;
  // Scales from the largest down; an amount that rounds up to 1.000 of a word (999.999 → "1.000 bin") is said with
  // the next word up instead ("1 milyon").
  for (let i = 0; i < SCALES.length; i++) {
    const [size, word] = SCALES[i]!;
    if (Math.abs(n) < size) continue;
    return scaled(n, size, word, i > 0 ? SCALES[i - 1] : undefined) + unit;
  }
  const whole = Math.round(n);
  if (Math.abs(whole) >= 1_000) return scaled(n, 1e3, "bin", undefined) + unit;
  return `${fixed(0).format(n)}${unit}`;
}

/** Fewer significant digits for a small coefficient: one decimal under ten, none above. */
function rounded(v: number): number {
  return Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v);
}

function scaled(n: number, size: number, word: string, up: readonly [number, string] | undefined): string {
  const v = rounded(n / size);
  if (up && Math.abs(v) >= up[0] / size) return `${fixed(0).format(rounded(n / up[0]))} ${up[1]}`;
  const body = Math.abs(v) < 10 ? fixed(1).format(v).replace(/,0$/, "") : fixed(0).format(v);
  return `${body} ${word}`;
}

/** The change as a screen reader says it: "yüzde 1,05 yukarı", "yüzde 0,85 aşağı", "değişmedi". */
export function changeWords(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "değişim bilgisi yok";
  const body = fixed(2).format(Math.abs(pct));
  if (body === "0,00") return "değişmedi";
  return `yüzde ${body} ${pct > 0 ? "yukarı" : "aşağı"}`;
}

const COMPANY_FORM = /\s+(T\.A\.Ş\.|A\.Ş\.|A\.O\.|A\.Ş|AŞ)$/u;
const LOWER_WORDS = new Set(["ve", "ile"]);

/**
 * "DOĞU ENERJİ ÜRETİM A.Ş." → "Doğu Enerji Üretim": a KAP name (capitals, ending in its company form) reads as a
 * name. Any other name ("BIST 100", "Farazi Robotics", "S&P 500") is left as it is.
 */
export function displayName(name: string): string {
  const bare = name.replace(COMPANY_FORM, "").trim();
  if (bare === name.trim()) return bare;
  // Two-letter words are abbreviations ("YO"); "ve" and "ile" stay small.
  return titleTr(bare)
    .split(" ")
    .map((w) => {
      const lower = w.toLocaleLowerCase("tr-TR");
      if (LOWER_WORDS.has(lower)) return lower;
      return w.length <= 2 && /^\p{L}+$/u.test(w) ? w.toLocaleUpperCase("tr-TR") : w;
    })
    .join(" ");
}

const SIGNS: Readonly<Record<string, string>> = { USDTRY: "$", EURTRY: "€", GBPTRY: "£", ALTIN: "Au", ONS: "Au", NDX: "NQ" };

/** A Borsa İstanbul index by its number: XU100 → "100", XU030 → "30". */
const BIST_INDEX = /^X[A-Z]0*(\d{1,3})$/;

/**
 * The letters on an instrument's disc: two letters of the code, a currency's or a metal's own sign, or a BIST index's
 * number (BIST 100 and BIST 30 would otherwise both read "XU").
 */
export function monogram(q: { segment: MarketSegment; code: string }): string {
  const index = q.segment === "endeks" ? BIST_INDEX.exec(q.code)?.[1] : undefined;
  return SIGNS[q.code] ?? index ?? q.code.slice(0, 2);
}
