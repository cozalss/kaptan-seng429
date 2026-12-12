"use client";

import "./opinions.css";

import Link from "next/link";
import { useMemo } from "react";
import type { MarketSegment } from "@/lib/domain/markets";
import { OpinionSegment } from "@/lib/domain/opinions";
import { useApiQuery } from "@/lib/api/react";
import { currentTimeMs, useNow } from "@/lib/clock";
import { opinionsHref, sortByDate } from "@/lib/opinions/feed";
import { SkeletonLines } from "@/components/ui/primitives";
import { ConsensusLine } from "./consensus";
import { OpinionRow } from "./opinion-row";

const SHOWN = 3;

/**
 * "Kurumlar ne diyor?" on one share's price page: each source's count (never averaged together), then the newest
 * opinions, and a link to the whole list. Renders nothing for anything but a Borsa İstanbul or US share. Place it in
 * the markets detail grid; it carries its own ink rule and heading.
 */
export function OpinionsBlock({ segment, code }: { segment: MarketSegment; code: string }) {
  const seg = OpinionSegment.safeParse(segment);
  if (!seg.success) return null;
  return <Block segment={seg.data} code={code} />;
}

function Block({ segment, code }: { segment: OpinionSegment; code: string }) {
  const q = useApiQuery((api) => api.opinionsFor(segment, code), [segment, code]);
  const nowMs = useNow(60_000) ?? currentTimeMs();
  const rows = useMemo(() => (q.data ? sortByDate(q.data.opinions) : []), [q.data]);
  const d = q.data;
  return (
    <section className="op-block" aria-labelledby="op-block-title">
      <h2 id="op-block-title" className="u-chapter text-ink">
        Kurumlar ne diyor?
      </h2>
      <p className="op-block-lead">Aracı kurumların bu hisse için yayımladığı görüşler. Kararı sen verirsin; KAPtan burada kendi görüşünü söylemez.</p>
      {!d ? (
        q.error ? (
          <p className="op-quiet">
            Kurum görüşlerini şu an getiremedim.{" "}
            <button type="button" className="op-link-button" onClick={() => void q.refetch()}>
              Yeniden dene
            </button>
          </p>
        ) : (
          <SkeletonLines lines={4} />
        )
      ) : d.consensus.length === 0 && rows.length === 0 ? (
        <p className="op-quiet">Bu hisse için elimde bir kurum görüşü yok.</p>
      ) : (
        <>
          {d.consensus.length > 0 ? (
            <div className="op-cons-list">
              {d.consensus.map((c) => (
                <ConsensusLine key={c.source} c={c} price={d.price} />
              ))}
            </div>
          ) : null}
          {rows.length > 0 ? (
            <>
              <h3 className="op-block-sub">Son görüşler</h3>
              <ol className="op-list op-list--block">
                {rows.slice(0, SHOWN).map((o) => (
                  <OpinionRow key={`${o.source}:${o.institution}:${o.date}:${o.rating_raw}`} o={o} price={d.price} nowMs={nowMs} bare />
                ))}
              </ol>
            </>
          ) : null}
          <p className="op-target-note">Hedef fiyat: kurumun yaklaşık bir yıl içinde beklediği fiyat. Tahmindir, söz değildir.</p>
        </>
      )}
      <Link href={opinionsHref(segment, code)} className="op-more">
        {rows.length > SHOWN ? `Bu hisse için ${rows.length} görüşün hepsini gör →` : "Bu hissenin bütün görüşleri →"}
      </Link>
    </section>
  );
}
