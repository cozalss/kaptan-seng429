"use client";

import "@/components/company/company.css";
import "./detail.css";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartRange, MarketQuote, MarketSegment } from "@/lib/domain/markets";
import { currentTimeMs, useNow } from "@/lib/clock";
import { CLOSED_MS } from "@/lib/markets/poll";
import { useMarketsOwner } from "@/lib/markets/market-memory";
import { useMarketFeed } from "@/lib/markets/use-market-feed";
import { href, ROUTES } from "@/lib/nav";
import { PageHeader, ScreenState } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { MarketChart } from "@/components/markets/chart/market-chart";
import { MarketStar } from "@/components/markets/shared/star-button";
import { RangeTabs } from "@/components/markets/chart/range-tabs";
import { latestPrice } from "@/components/markets/chart/kap-events";
import { AboutBlock } from "./about-block";
import { defaultRange, detailSentence, emptyLineText, historyNote, listSegmentOf, marketName, pollEveryMs, priceFormatOf, SEGMENT_TAB } from "./detail-words";
import { OpinionsBlock } from "@/components/opinions/opinions-block";
import { KaptanBlock } from "./kaptan-block";
import { PriceHead } from "./price-head";
import { StatsGrid } from "./stats-grid";

const NOT_FOUND = "bulamadım";
/** The backend's 503 when a price source is down: a wait, not a missing symbol and not an alarm. */
const PROVIDER_DOWN = "provider_unavailable";
/** 1G refreshes while its market trades; longer ranges barely move within a visit. */
const DAY_LINE_MS = 60_000;
const LONG_LINE_MS = 30 * 60_000;

/**
 * /piyasalar/[segment]/[kod]: one instrument, price first. The sentence says where it stands, the big price rolls on
 * each poll (at its market's pace, slower while it is closed, never while the tab is hidden), the range chart reads
 * it against yesterday or the range's start, and the numbers follow. A BIST share adds what KAPtan saw in it and a link
 * to its company page; everything else gets a plain "Hakkında". `segment` and `code` are null for a malformed address.
 */
export function MarketDetailScreen({ segment, code }: { segment: MarketSegment | null; code: string | null }) {
  if (!segment || !code) return <NotFound code={code} />;
  return <Loaded segment={segment} code={code} />;
}

function Loaded({ segment, code }: { segment: MarketSegment; code: string }) {
  useMarketsOwner();
  const missing = useRef(false);
  const feed = useMarketFeed(
    `detail:${segment}:${code}`,
    (api) => api.marketsQuote(segment, code),
    (q) => (missing.current ? CLOSED_MS : pollEveryMs(q, currentTimeMs())),
  );
  const providerDown = feed.errorCode === PROVIDER_DOWN;
  const notFound = !feed.data && !providerDown && (feed.errorCode === "not_found" || (feed.error?.includes(NOT_FOUND) ?? false));
  // An unknown symbol is asked again only slowly (a later answer may still find it).
  useEffect(() => {
    missing.current = notFound;
  }, [notFound]);
  if (!feed.data) {
    if (notFound) return <NotFound code={code} />;
    if (providerDown) {
      return (
        <div className="md-screen">
          <ScreenState kind="empty" title="Fiyat kaynağına şu an ulaşamıyorum." onRetry={() => void feed.refetch()} action={<BackLink />}>
            Biraz sonra kendim de yeniden deneyeceğim; istersen şimdi de deneyebilirsin.
          </ScreenState>
        </div>
      );
    }
    if (feed.error) {
      return (
        <div className="md-screen">
          <ScreenState kind="error" title="Fiyatı şu an getiremedim." onRetry={() => void feed.refetch()} action={<BackLink />}>
            İnternet bağlantını ya da KAPtan’ın çalıştığını kontrol et; birazdan kendim de yeniden deneyeceğim.
          </ScreenState>
        </div>
      );
    }
    return (
      <div className="md-screen">
        <ScreenState kind="loading" title={`${code} fiyatını getiriyorum…`} />
      </div>
    );
  }
  return <Detail q={feed.data} failing={feed.error !== null} onRetry={() => void feed.refetch()} />;
}

function BackLink({ to = ROUTES.piyasalar, label = "Piyasalar’a dön" }: { to?: string; label?: string }) {
  return (
    <Button asChild variant="secondary">
      <Link href={to}>{label}</Link>
    </Button>
  );
}

function NotFound({ code }: { code: string | null }) {
  return (
    <div className="md-screen">
      <ScreenState kind="empty" title="Bu sembolü bulamadım." action={<BackLink />}>
        {code ? `“${code}” diye bir hisse, coin ya da kur bilmiyorum. ` : null}Kodu doğru yazdığından emin ol; üstteki aramadan adıyla da bulabilirsin.
      </ScreenState>
    </div>
  );
}

function Crumbs({ q }: { q: MarketQuote }) {
  const tab = listSegmentOf(q);
  return (
    <nav aria-label="Konum" className="md-crumbs">
      <ol>
        <li>
          <Link href={ROUTES.piyasalar}>Piyasalar</Link>
        </li>
        <li>
          <Link href={href.markets(tab)}>{SEGMENT_TAB[tab]}</Link>
        </li>
        <li aria-current="page">{q.code}</li>
      </ol>
    </nav>
  );
}

function Detail({ q, failing, onRetry }: { q: MarketQuote; failing: boolean; onRetry: () => void }) {
  const nowMs = useNow(30_000) ?? currentTimeMs();
  // Until a range is picked, the default follows the server's clock: the first render may still read the browser's.
  const [picked, setPicked] = useState<ChartRange | null>(null);
  const range = picked ?? defaultRange(q, nowMs);
  const share = q.segment === "bist";
  return (
    <div className="md-screen">
      <Crumbs q={q} />
      <PageHeader name={`${q.code} · ${marketName(q)}`} title={detailSentence(q, nowMs)} actions={<MarketStar segment={q.segment} code={q.code} watched={q.watched} variant="full" />} />
      <div className="md-grid">
        <section className="md-main" aria-label="Fiyat">
          <PriceHead q={q} nowMs={nowMs} failing={failing} onRetry={onRetry} />
          <RangeLine key={range} q={q} range={range} />
          <RangeTabs value={range} onChange={setPicked} />
        </section>
        <aside className="md-side" aria-label={share ? "KAPtan" : "Hakkında"}>
          {share ? <KaptanBlock q={q} nowMs={nowMs} /> : <AboutBlock q={q} />}
        </aside>
        <section className="md-stats" aria-labelledby="md-rakamlar">
          <h2 id="md-rakamlar" className="u-chapter text-ink">
            Rakamlar
          </h2>
          <StatsGrid q={q} />
        </section>
        <OpinionsBlock segment={q.segment} code={q.code} />
      </div>
    </div>
  );
}

/** One range's line, keyed by range: a range seen before in this visit comes back at once from memory. */
function RangeLine({ q, range }: { q: MarketQuote; range: ChartRange }) {
  const trades = q.market_state === "open" || q.market_state === "always";
  const feed = useMarketFeed(
    `chart:${q.segment}:${q.code}:${range}`,
    (api) => api.marketsChart(q.segment, q.code, range),
    () => (range === "1g" && trades ? DAY_LINE_MS : LONG_LINE_MS),
  );
  const points = feed.data?.points ?? null;
  const latest = useMemo(() => latestPrice(points ?? [], q.price, q.as_of), [points, q.price, q.as_of]);
  const fmt = useMemo(() => priceFormatOf(q), [q]);
  return (
    <MarketChart
      range={range}
      points={points}
      prevClose={feed.data?.prev_close ?? null}
      events={feed.data?.events}
      latest={latest}
      fmt={fmt}
      alwaysOpen={q.market_state === "always"}
      dayChangeShown
      pins={q.segment === "bist"}
      emptyText={emptyLineText(range, q)}
      note={points ? historyNote(range, points) : null}
      error={feed.data ? null : feed.error}
      errorCalm={feed.errorCode === PROVIDER_DOWN}
      onRetry={() => void feed.refetch()}
    />
  );
}
