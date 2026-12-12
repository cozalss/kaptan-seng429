import type { ReactNode } from "react";
import type { MarketQuote } from "@/lib/domain/markets";
import { fmtBigMoney } from "@/lib/markets/format";
import { priceFormatOf } from "./detail-words";

/**
 * The quiet numbers, in plain words (no F/K, no PD/DD): the day's and the year's range with where the price sits in
 * it, what changed hands, and what the whole company (or coin) is worth when the API knows it. A missing number says
 * "Kayıtlı değil", never 0; a number that does not exist for the instrument (an exchange rate's volume) is left out.
 */
const NONE = "Kayıtlı değil";
const COUNT_SCALES: ReadonlyArray<readonly [number, string]> = [
  [1e12, "trilyon"],
  [1e9, "milyar"],
  [1e6, "milyon"],
  [1e3, "bin"],
];

/** "12,4 milyon adet", "318 bin adet", "640 adet". */
export function fmtBigCount(n: number): string {
  for (const [size, word] of COUNT_SCALES) {
    if (Math.abs(n) < size) continue;
    const v = n / size;
    const body = v.toLocaleString("tr-TR", { maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0 });
    return `${body} ${word} adet`;
  }
  return `${Math.round(n).toLocaleString("tr-TR")} adet`;
}

/** Where the price sits between a low and a high, 0..1 (the middle when the two are the same). */
export function rangePosition(low: number, high: number, price: number): number {
  if (high <= low) return 0.5;
  return Math.max(0, Math.min(1, (price - low) / (high - low)));
}

interface Row {
  label: string;
  value: ReactNode;
}

type Fmt = (v: number) => string;

function RangeBar({ low, high, price, fmt, when }: { low: number; high: number; price: number | null; fmt: Fmt; when: string }) {
  const at = price === null ? null : rangePosition(low, high, price);
  const said = `${when} ${fmt(low)} ile ${fmt(high)} arasında${price === null ? "." : `; şu an ${fmt(price)}.`}`;
  return (
    <span className="md-range" role="img" aria-label={said}>
      <span aria-hidden className="md-range-track">
        {at === null ? null : <span className="md-range-tick" style={{ left: `${at * 100}%` }} />}
      </span>
      <span aria-hidden className="md-range-ends">
        <span>{fmt(low)}</span>
        <span>{fmt(high)}</span>
      </span>
    </span>
  );
}

function rangeRow(label: string, when: string, low: number | null, high: number | null, q: MarketQuote, fmt: Fmt): Row {
  return { label, value: low !== null && high !== null ? <RangeBar low={low} high={high} price={q.price} fmt={fmt} when={when} /> : NONE };
}

/** The rows for an instrument: what it has, in its market's words. */
export function statRows(q: MarketQuote): Row[] {
  const fmt: Fmt = priceFormatOf(q);
  const coin = q.segment === "kripto";
  const tradable = q.segment === "bist" || q.segment === "abd" || coin;
  const today = q.market_state === "open";
  const dayRange = coin ? "Son 24 saatin aralığı" : today ? "Bugünün aralığı" : "Son günün aralığı";
  const wordsOf = coin ? "Son 24 saatte" : today ? "Bugün" : "Son gün";
  const rows: Row[] = [
    rangeRow(dayRange, wordsOf, q.day_low, q.day_high, q, fmt),
    rangeRow("Son 1 yılın aralığı", "Son 1 yılda", q.year_low, q.year_high, q, fmt),
  ];
  if (tradable || q.volume !== null) rows.push({ label: `${wordsOf} el değiştiren adet`, value: q.volume === null ? NONE : fmtBigCount(q.volume) });
  if (tradable || q.turnover !== null) rows.push({ label: `${wordsOf} el değiştiren para`, value: q.turnover === null ? NONE : fmtBigMoney(q.turnover, q.currency) });
  if (q.market_cap !== null) rows.push({ label: coin ? "Toplam değeri" : "Şirketin borsadaki değeri", value: fmtBigMoney(q.market_cap, q.currency) });
  return rows;
}

export function StatsGrid({ q }: { q: MarketQuote }) {
  return (
    <dl className="md-stats-grid">
      {statRows(q).map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd className="tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
