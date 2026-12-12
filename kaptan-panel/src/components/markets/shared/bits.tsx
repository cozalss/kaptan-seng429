import "./markets.css";

import type { KaptanMarks as Marks, MarketBadge, MarketQuote, MarketSegment } from "@/lib/domain/markets";
import { changeWords, fmtChangePct, monogram } from "@/lib/markets/format";
import { cn } from "@/lib/utils";

/**
 * Small read-only pieces of a market row, also used by the detail page. Each takes plain props and draws one thing.
 */

/** The instrument's disc: two letters (or a currency's sign) on a coin; an index is a seal in ink. Decoration. */
export function MonogramDisc({ segment, code, className }: { segment: MarketSegment; code: string; className?: string }) {
  const text = monogram({ segment, code });
  const kind = segment === "endeks" ? "endeks" : segment === "doviz" ? "sign" : segment === "kripto" ? "kripto" : "plain";
  return (
    <span aria-hidden data-kind={kind} className={cn("mk-disc", className)}>
      {text}
    </span>
  );
}

const signOf = (pct: number | null): "up" | "down" | "flat" => {
  const printed = fmtChangePct(pct);
  if (printed === "—" || printed === "%0,00") return "flat";
  return (pct ?? 0) > 0 ? "up" : "down";
};

/**
 * The change chip: "+%1,05" in gain ink, "−%0,85" in loss ink, "%0,00" in plain ink; two decimals so a column lines
 * up. The screen reader hears words ("yüzde 1,05 yukarı"), never a bare minus sign.
 */
export function ChangePill({ pct, className }: { pct: number | null; className?: string }) {
  return (
    <span data-sign={signOf(pct)} className={cn("mk-chip", className)}>
      <span aria-hidden>{fmtChangePct(pct)}</span>
      <span className="sr-only">{changeWords(pct)}</span>
    </span>
  );
}

type MarkKind = "pending" | "kap" | "held";

/** KAPtan's marks on a BIST share, most useful first: a proposal waiting, KAP disclosures today, you hold it. */
export function marksOf(marks: Marks | null): { kind: MarkKind; text: string }[] {
  if (!marks) return [];
  const out: { kind: MarkKind; text: string }[] = [];
  if (marks.pending_proposal) out.push({ kind: "pending", text: "Öneri bekliyor" });
  if (marks.kap_today > 0) out.push({ kind: "kap", text: `KAP: ${marks.kap_today} duyuru` });
  if (marks.held) out.push({ kind: "held", text: "Sende" });
  return out;
}

/** The one mark a row has room for (the highest); nothing when there is none. */
export function KaptanMark({ marks }: { marks: Marks | null }) {
  const top = marksOf(marks)[0];
  if (!top) return null;
  return (
    <span data-kind={top.kind} className="mk-mark">
      {top.text}
    </span>
  );
}

/** Every mark, as small labelled chips (the detail page). */
export function KaptanMarks({ marks, className }: { marks: Marks | null; className?: string }) {
  const all = marksOf(marks);
  if (all.length === 0) return null;
  return (
    <ul aria-label="KAPtan’ın işaretleri" className={cn("mk-marks", className)}>
      {all.map((m) => (
        <li key={m.kind} data-kind={m.kind} className="mk-mark">
          {m.text}
        </li>
      ))}
    </ul>
  );
}

/** Active SPK / VBTS measures ("Tedbirli", "Brüt takas"), in the API's words, on engraved lines. */
export function TedbirBadges({ badges, max = 2, className }: { badges: readonly MarketBadge[]; max?: number; className?: string }) {
  if (badges.length === 0) return null;
  const shown = badges.slice(0, max);
  const more = badges.length - shown.length;
  return (
    <span className={cn("mk-badge-span", className)}>
      {shown.map((b) => (
        <span key={b.kind} className="mk-badge">
          {b.label_tr}
        </span>
      ))}
      {more > 0 ? <span className="mk-badge">+{more}</span> : null}
    </span>
  );
}

/** "fiyat yok" for a screen reader beside a dash. */
export function NoPrice() {
  return (
    <>
      <span aria-hidden>—</span>
      <span className="sr-only">fiyat yok</span>
    </>
  );
}

/** What a row of a quote needs to know about its price, for keys and memo comparisons. */
export type QuotePrice = Pick<MarketQuote, "segment" | "code" | "currency" | "price">;
