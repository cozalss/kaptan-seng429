"use client";

import "./gauges.css";

import Link from "next/link";
import { useMemo } from "react";
import { marketKey, type MarketOverview, type MarketQuote } from "@/lib/domain/markets";
import { fmtChangePct } from "@/lib/markets/format";
import { isLive } from "@/lib/markets/time";
import type { MarketFeed } from "@/lib/markets/use-market-feed";
import { useSparklines } from "@/lib/markets/use-sparklines";
import { useNow } from "@/lib/clock";
import { href } from "@/lib/nav";
import { signTone } from "@/components/story/sign-tone";
import { Skeleton } from "@/components/ui/primitives";
import { MarketSpark, MarketTime, PriceFlow } from "@/components/markets/shared";

/** Gram altın is not quoted anywhere: it is the ounce price times the dollar, divided by 31,1 grams. */
const COMPUTED_NOTE = "Ons fiyatı ve dolar kurundan hesaplandı.";

/**
 * Six gauges on one full-bleed band: BIST 100, S&P 500, Nasdaq 100, Bitcoin, Dolar, Gram altın. Each cell is one link
 * to its price page, read as its visible words ("BIST 100, 10.842,31, +%0,84, Açık · 13:25"); its digits roll on a
 * change; its foot is the day's line against yesterday's close. Gram altın is marked as computed.
 */
export function HeaderStrip({ feed }: { feed: MarketFeed<MarketOverview> }) {
  const items = feed.data?.items;
  const ids = useMemo(() => (items ?? []).map(marketKey), [items]);
  const sparks = useSparklines(ids);
  const now = useNow(30_000);
  return (
    <div className="mk-gauges u-bleed">
      <ul aria-label="Önemli göstergeler" className="mk-gauges__list u-page">
        {items
          ? items.map((q) => (
              <li key={marketKey(q)} className="mk-gauges__item">
                <Gauge quote={q} spark={sparks.series.get(marketKey(q))} observe={sparks.observe} live={now !== null && isLive(q, now)} />
              </li>
            ))
          : STRIP_NAMES.map((name) => (
              <li key={name} className="mk-gauges__item">
                <GaugeSkeleton name={name} failed={feed.error !== null} />
              </li>
            ))}
      </ul>
    </div>
  );
}

function Gauge({ quote: q, spark, observe, live }: { quote: MarketQuote; spark?: readonly number[]; observe: (el: Element | null) => (() => void) | undefined; live: boolean }) {
  const computed = q.segment === "doviz" && q.code === "ALTIN";
  const waterline = q.price !== null && q.change !== null ? q.price - q.change : null;
  return (
    <Link href={href.market(q.segment, q.code)} prefetch={false} className="mk-cell" data-spark-key={marketKey(q)} ref={observe} title={computed ? COMPUTED_NOTE : undefined}>
      <span className="mk-cell__name">{q.name}</span>
      <span className="mk-cell__value">
        {computed ? (
          <>
            <span aria-hidden className="mk-cell__approx">
              ≈
            </span>
            <span className="sr-only">yaklaşık </span>
          </>
        ) : null}
        <PriceFlow quote={q} />
      </span>
      <span className="mk-cell__row">
        <span className={signTone(q.change_pct)}>{fmtChangePct(q.change_pct)}</span>
        <MarketTime phase={q.market_state} asOf={q.as_of} live={live} compact />
      </span>
      <span aria-hidden className="mk-cell__water">
        <MarketSpark values={spark} waterline={waterline} last={q.price} />
      </span>
    </Link>
  );
}

/** The six gauges' names, for the cells before the first answer (and when it does not come). */
const STRIP_NAMES = ["BIST 100", "S&P 500", "Nasdaq 100", "Bitcoin", "Dolar", "Gram altın"] as const;

/** Bars in the gauge's shape under its name; when the strip could not be read, the name and one quiet dash. */
function GaugeSkeleton({ name, failed }: { name: string; failed: boolean }) {
  return (
    <div className="mk-cell" title={failed ? "Şu an gelmiyor" : undefined}>
      <span className="mk-cell__name">{name}</span>
      {failed ? (
        <span className="mk-cell__value text-ink-soft">
          —<span className="sr-only"> şu an gelmiyor</span>
        </span>
      ) : (
        <>
          <Skeleton className="mt-3 h-5 w-24" />
          <Skeleton className="mt-2 h-3 w-20" />
        </>
      )}
    </div>
  );
}
