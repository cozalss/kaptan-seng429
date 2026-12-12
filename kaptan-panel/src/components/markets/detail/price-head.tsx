"use client";

import type { MarketQuote } from "@/lib/domain/markets";
import { changeWords, fmtChangePct } from "@/lib/markets/format";
import { isLive } from "@/lib/markets/time";
import { cn } from "@/lib/utils";
import { signTone } from "@/components/story/sign-tone";
import { signedAmount } from "@/components/markets/chart/chart-words";
import { KaptanMarks, TedbirBadges } from "@/components/markets/shared/bits";
import { MarketTime } from "@/components/markets/shared/market-time";
import { PriceFlow } from "@/components/markets/shared/price";
import { priceFormatOf, quoteChangeWord } from "./detail-words";

/** Gram altın is the ounce times the dollar rate, worked out by the backend: it says so. */
export const isComputedGold = (q: Pick<MarketQuote, "segment" | "code">) => q.segment === "doviz" && q.code === "ALTIN";

/**
 * The price, big and first: the figure (rolling on a new poll), its change in gain or loss ink with the sign written,
 * the day that change is about, and the market time it traded at ("Açık · 14:05", "Kapalı · Cuma 18:10"). When a poll
 * fails the old price stays and one quiet line says so, with "Yeniden dene". KAPtan's marks and any SPK/VBTS measure
 * follow as small chips.
 */
export function PriceHead({ q, nowMs, failing, onRetry }: { q: MarketQuote; nowMs: number; failing: boolean; onRetry: () => void }) {
  const fmt = priceFormatOf(q);
  const gold = isComputedGold(q);
  return (
    <div className="md-price">
      <p className="md-big">
        {gold && q.price !== null ? (
          <>
            <span aria-hidden className="md-approx">
              ≈
            </span>
            <span className="sr-only">yaklaşık </span>
          </>
        ) : null}
        <PriceFlow quote={q} detail />
      </p>
      {q.change !== null && q.change_pct !== null ? (
        <p className="md-change">
          <span aria-hidden className={cn("md-change-fig", signTone(q.change_pct))}>
            {signedAmount(q.change, fmt)} · {fmtChangePct(q.change_pct)}
          </span>
          <span className="sr-only">{changeWords(q.change_pct)}, </span>
          <span className="md-change-word">{quoteChangeWord(q, nowMs)}</span>
        </p>
      ) : null}
      <p className="md-when">
        <MarketTime phase={q.market_state} asOf={q.as_of} live={isLive(q, nowMs)} />
        {failing ? (
          <span className="md-stale">
            <span aria-hidden>·</span> şu an yenilenmiyor
            <button type="button" className="md-retry" onClick={onRetry}>
              Yeniden dene
            </button>
          </span>
        ) : null}
      </p>
      {gold ? <p className="md-quiet">Ons fiyatı ve dolar kurundan hesaplandı.</p> : null}
      {q.kaptan || q.badges.length > 0 ? (
        <div className="md-chips">
          <KaptanMarks marks={q.kaptan} />
          <TedbirBadges badges={q.badges} max={q.badges.length} />
        </div>
      ) : null}
    </div>
  );
}
