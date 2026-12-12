"use client";

import "./markets.css";
import "./row.css";

import Link from "next/link";
import { memo } from "react";
import { marketKey, type MarketQuote } from "@/lib/domain/markets";
import { displayName, fmtBigMoney } from "@/lib/markets/format";
import { ChangePill, KaptanMark, MonogramDisc, TedbirBadges } from "./bits";
import { MarketSpark } from "./market-spark";
import { PriceFlow, PriceText, type PriceTick } from "./price";
import { MarketStar } from "./star-button";

export interface MarketRowProps {
  quote: MarketQuote;
  /** The instrument's price page. */
  href: string;
  /**
   * The row's own market time ("12:02", "Cuma 18:10"), only when it is more than 5 minutes off its section's
   * (`rowTimeNote`, worked out by the table so the 30-second clock never re-renders a row whose words stay the same).
   */
  timeNote?: string | null;
  /** The day's line; undefined = not asked for (the box stays empty). */
  spark?: readonly number[];
  tick?: PriceTick | null;
  /** Rolling digits for the price (short lists only). */
  flow?: boolean;
  /** Lay the row out at once (the first screenful); later rows skip layout until scrolled to. */
  eager?: boolean;
  /** Registers the row for lazy sparklines (`useSparklines().observe`). */
  observe?: (el: Element | null) => (() => void) | undefined;
  announce?: (sentence: string) => void;
  /** The star was pressed (before the server answers); may return the undo for a refusal. */
  onStarToggle?: (quote: MarketQuote, want: boolean) => (() => void) | undefined;
  /** The server's answer to a star. */
  onStarred?: (quote: MarketQuote, watched: boolean) => void;
}

/**
 * One instrument in a market table (role="row"): disc, name over code and one KAPtan mark or measure, the day's line
 * against yesterday's close, the price (and its own time when it differs), the change chip, the money traded and the
 * star. The name is the row's single tab stop and its link covers the whole row.
 */
function Row({ quote: q, href, timeNote: note = null, spark, tick, flow = false, eager = false, observe, announce, onStarToggle, onStarred }: MarketRowProps) {
  const name = displayName(q.name);
  const waterline = q.price !== null && q.change !== null ? q.price - q.change : null;
  return (
    <div role="row" className="mk-row" data-eager={eager || undefined} data-spark-key={marketKey(q)} data-code={q.code} data-state={q.market_state} ref={observe}>
      <span role="cell" className="mk-c-disc">
        <MonogramDisc segment={q.segment} code={q.code} />
      </span>
      <span role="cell" className="mk-c-name">
        <Link href={href} prefetch={false} className="mk-name" title={name}>
          {name}
        </Link>
        <span className="mk-meta">
          <span className="code">{q.code}</span>
          <RowMeta quote={q} />
        </span>
      </span>
      <span role="cell" className="mk-c-spark">
        <MarketSpark values={spark} waterline={waterline} last={q.price} />
      </span>
      <span role="cell" className="mk-c-price">
        {flow ? <PriceFlow quote={q} /> : <PriceText quote={q} tick={tick} />}
        {note ? <span className="mk-asof">{note}</span> : null}
      </span>
      <span role="cell" className="mk-c-chg">
        <ChangePill pct={q.change_pct} />
      </span>
      <span role="cell" className="mk-c-vol">
        {q.turnover === null ? <span aria-hidden>—</span> : fmtBigMoney(q.turnover, q.currency)}
      </span>
      <span role="cell" className="mk-c-star">
        <MarketStar
          segment={q.segment}
          code={q.code}
          watched={q.watched}
          announce={announce}
          onToggle={onStarToggle ? (want) => onStarToggle(q, want) : undefined}
          onChange={onStarred ? (watched) => onStarred(q, watched) : undefined}
        />
      </span>
    </div>
  );
}

/** Line 2 after the code: no price today, else one measure badge, else KAPtan's highest mark. */
function RowMeta({ quote: q }: { quote: MarketQuote }) {
  if (q.price === null) return <Sep>Bugün işlem görmedi</Sep>;
  if (q.badges.length > 0) return <TedbirBadges badges={q.badges} max={1} />;
  const mark = <KaptanMark marks={q.kaptan} />;
  if (!q.kaptan || (!q.kaptan.pending_proposal && q.kaptan.kap_today === 0 && !q.kaptan.held)) return null;
  return <Sep>{mark}</Sep>;
}

function Sep({ children }: { children: React.ReactNode }) {
  return (
    <>
      <span aria-hidden className="mk-sep">
        ·
      </span>
      <span className="truncate">{children}</span>
    </>
  );
}

const sameBadges = (a: MarketQuote["badges"], b: MarketQuote["badges"]) =>
  a === b || (a.length === b.length && a.every((x, i) => x.kind === b[i]?.kind && x.label_tr === b[i]?.label_tr));

const sameMarks = (a: MarketQuote["kaptan"], b: MarketQuote["kaptan"]) =>
  a === b || (a !== null && b !== null && a.pending_proposal === b.pending_proposal && a.kap_today === b.kap_today && a.held === b.held);

/** A poll re-renders only the rows whose numbers, time, marks or line changed. */
function same(a: MarketRowProps, b: MarketRowProps): boolean {
  const x = a.quote;
  const y = b.quote;
  return (
    x.code === y.code &&
    x.segment === y.segment &&
    x.name === y.name &&
    x.currency === y.currency &&
    x.market_state === y.market_state &&
    x.price === y.price &&
    x.change === y.change &&
    x.change_pct === y.change_pct &&
    x.turnover === y.turnover &&
    x.as_of === y.as_of &&
    x.watched === y.watched &&
    sameBadges(x.badges, y.badges) &&
    sameMarks(x.kaptan, y.kaptan) &&
    a.href === b.href &&
    (a.timeNote ?? null) === (b.timeNote ?? null) &&
    a.spark === b.spark &&
    a.tick?.n === b.tick?.n &&
    a.flow === b.flow &&
    a.eager === b.eager &&
    a.observe === b.observe &&
    a.announce === b.announce &&
    a.onStarToggle === b.onStarToggle &&
    a.onStarred === b.onStarred
  );
}

export const MarketRow = memo(Row, same);
