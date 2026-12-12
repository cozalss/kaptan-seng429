"use client";

import "./markets.css";

import type { MarketPhase } from "@/lib/domain/markets";
import { useNow } from "@/lib/clock";
import { marketTimeLabel, shortMarketClock } from "@/lib/markets/time";
import { exactPriceTime } from "@/lib/solo/money-words";
import { cn } from "@/lib/utils";

const NOW_EVERY_MS = 30_000;

/**
 * A market's state and the market time of its prices, said once per section: "● Açık · 14:05", "○ Kapalı · Cuma
 * 18:10", "◐ Açılmadan önce · Cuma gecesi 00:00". The dot never pulses; `live` (crypto, US, FX under a minute old)
 * only adds a still ring. The exact time is on hover and focus, and in words for screen readers. Never a live region.
 * `compact` (the header strip's gauges): the dot and the short time only ("● 14:05", "○ cuma"); the state word is
 * still read aloud.
 */
export function MarketTime({
  phase,
  asOf,
  live = false,
  prefix,
  compact = false,
  className,
}: {
  phase: MarketPhase;
  asOf: string | null;
  live?: boolean;
  prefix?: string;
  compact?: boolean;
  className?: string;
}) {
  const now = useNow(NOW_EVERY_MS);
  // Until the clock is known (first paint) only the state word shows; the time follows a moment later.
  const label = marketTimeLabel(phase, asOf, now ?? 0);
  const clock = asOf && now !== null ? (compact ? shortMarketClock(asOf, now) : label.clock) : null;
  return (
    <span className={cn("mk-time", className)} data-tone={label.tone}>
      <span aria-hidden data-tone={label.tone} data-live={live || undefined} className="mk-lamp" />
      <span>
        {prefix ? `${prefix} · ` : null}
        <span className={compact ? "sr-only" : undefined}>{label.word}</span>
        {clock && asOf ? (
          <>
            {compact ? <span className="sr-only">, </span> : " · "}
            <time dateTime={asOf} title={exactPriceTime(asOf)}>
              {clock}
            </time>
            <span className="sr-only"> ({exactPriceTime(asOf)})</span>
          </>
        ) : null}
      </span>
    </span>
  );
}
