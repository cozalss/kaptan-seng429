"use client";

import "./opinions.css";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { MAX_OPINIONS, type Opinion, type OpinionSegment, type OpinionsFeed } from "@/lib/domain/opinions";
import { useApiQuery } from "@/lib/api/react";
import { currentTimeMs, useNow } from "@/lib/clock";
import { fmtDateTime } from "@/lib/format";
import { ROUTES } from "@/lib/nav";
import { applyFilters, changeCounts, feedQueryString, MARKET_WORDS, openingSentence, parseFeedQuery, sortByDate, type FeedQuery } from "@/lib/opinions/feed";
import { PageHeader, ScreenState } from "@/components/shell/page-frame";
import { possessive } from "@/components/story/turkish";
import { Controls } from "./controls";
import { Explainer } from "./explainer";
import { OpinionRow } from "./opinion-row";

const URL_SETTLE_MS = 300;
const LEAD = "Aracı kurumların hisseler için yayımladığı görüşler. Kararı sen verirsin; KAPtan burada kendi görüşünü söylemez.";

/** An answer remembers which market it was asked for, so a switch never shows the other market's rows. */
interface Tagged<T> {
  market: OpinionSegment;
  value: T;
}

/** Today's prices of a market's shares, by code (from Piyasalar's list; a missing one is simply not shown). */
function usePrices(market: OpinionSegment): ReadonlyMap<string, number> {
  const q = useApiQuery<Tagged<Map<string, number>>>(async (api) => {
    const list = await api.marketsList(market);
    return { market, value: new Map(list.items.flatMap((i) => (i.segment === market && i.price !== null ? [[i.code, i.price] as const] : []))) };
  }, [market]);
  return q.data?.market === market ? q.data.value : EMPTY_PRICES;
}
const EMPTY_PRICES: ReadonlyMap<string, number> = new Map();

/**
 * /piyasalar/kurumlar, "Kurumlar ne diyor?": what brokerage houses said lately about Borsa İstanbul and US shares,
 * newest first. Never ranked by the distance to a target; every row names its source and its day. The market, the
 * change filter and the share text ride in the address (`?piyasa=abd&degisim=yukselen&ara=frz`).
 */
export function OpinionsScreen() {
  const params = useSearchParams();
  const [query, setQuery] = useState<FeedQuery>(() => parseFeedQuery(params));
  const text = useDeferredValue(query.text);
  const nowMs = useNow(60_000) ?? currentTimeMs();
  const feed = useApiQuery<Tagged<OpinionsFeed>>(async (api) => ({ market: query.market, value: await api.opinionsFeed({ market: query.market, limit: MAX_OPINIONS }) }), [query.market]);
  const prices = usePrices(query.market);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = `${window.location.pathname}${feedQueryString(query)}`;
      if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, "", next);
    }, URL_SETTLE_MS);
    return () => clearTimeout(t);
  }, [query]);

  const data = feed.data?.market === query.market ? feed.data.value : null;
  const all = useMemo(() => (data ? sortByDate(data.items) : null), [data]);
  const rows = useMemo(() => (all ? applyFilters(all, { change: query.change, text }) : []), [all, query.change, text]);
  const counts = useMemo(() => (all ? changeCounts(applyFilters(all, { change: "all", text })) : null), [all, text]);

  const title = all ? openingSentence(query.market, all, nowMs) : "Kurumlar hisseler için ne diyor?";
  return (
    <div className="op-screen">
      <nav aria-label="Konum" className="op-crumbs">
        <ol>
          <li>
            <Link href={ROUTES.piyasalar}>Piyasalar</Link>
          </li>
          <li aria-current="page">Kurumlar ne diyor?</li>
        </ol>
      </nav>
      <PageHeader name="Kurumlar ne diyor?" title={title} lead={LEAD} />
      <div className="op-grid">
        <section className="op-main" aria-label="Kurum görüşleri">
          <Controls query={query} onQuery={setQuery} counts={counts} />
          <Body
            market={query.market}
            data={data}
            all={all}
            rows={rows}
            error={feed.error}
            prices={prices}
            nowMs={nowMs}
            onRetry={() => void feed.refetch()}
            onClear={() => setQuery((q) => ({ ...q, change: "all", text: "" }))}
          />
        </section>
        <aside className="op-side" aria-label="Nasıl okumalı?">
          <Explainer market={query.market} />
        </aside>
      </div>
    </div>
  );
}

function Body({
  market,
  data,
  all,
  rows,
  error,
  prices,
  nowMs,
  onRetry,
  onClear,
}: {
  market: OpinionSegment;
  data: OpinionsFeed | null;
  all: Opinion[] | null;
  rows: Opinion[];
  error: string | null;
  prices: ReadonlyMap<string, number>;
  nowMs: number;
  onRetry: () => void;
  onClear: () => void;
}) {
  if (!data || !all) {
    if (error) {
      return (
        <ScreenState kind="error" title="Kurum görüşlerini şu an getiremedim." onRetry={onRetry}>
          İnternet bağlantını ya da KAPtan’ın çalıştığını kontrol et; sonra yeniden dene.
        </ScreenState>
      );
    }
    return <ScreenState kind="loading" title="Kurum görüşlerini getiriyorum…" />;
  }
  if (all.length === 0) {
    return (
      <ScreenState kind="empty" title="İlk toplama bekleniyor.">
        {market === "bist"
          ? "Borsa İstanbul görüşlerini her borsa günü akşam 19:30’da toplarım; ilk toplamadan sonra burada görünür."
          : "ABD görüşlerini her sabah 07:30’da toplarım; ilk toplamadan sonra burada görünür."}
      </ScreenState>
    );
  }
  return (
    <>
      <div className="op-meta">
        <p role="status" className="op-count">
          {rows.length === all.length ? `${all.length} görüş, en yenisi üstte.` : `${all.length} görüşten ${possessive(String(rows.length))} gösteriliyor.`}
        </p>
        {data.updated_at ? <p className="op-updated">Son toplama: {fmtDateTime(data.updated_at)}</p> : null}
      </div>
      {error ? (
        <p className="op-stale">
          Yenileyemedim; gördüğün liste bir önceki toplamadan.{" "}
          <button type="button" className="op-link-button" onClick={onRetry}>
            Yeniden dene
          </button>
        </p>
      ) : null}
      {rows.length === 0 ? (
        <div className="op-nomatch">
          <p>Bu süzgece uyan bir görüş yok.</p>
          <button type="button" className="op-link-button" onClick={onClear}>
            Süzgeci temizle
          </button>
        </div>
      ) : (
        <ol className="op-list" aria-label={`${MARKET_WORDS[market]} için kurum görüşleri`}>
          {rows.map((o) => (
            <OpinionRow key={`${o.source}:${o.institution}:${o.code}:${o.date}:${o.rating_raw}`} o={o} price={prices.get(o.code) ?? null} nowMs={nowMs} />
          ))}
        </ol>
      )}
    </>
  );
}
