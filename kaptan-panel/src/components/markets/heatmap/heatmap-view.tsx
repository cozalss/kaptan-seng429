"use client";

import "./heatmap.css";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { MarketHeatmap, MarketPhase } from "@/lib/domain/markets";
import { changeWords, displayName, fmtChangePct } from "@/lib/markets/format";
import { CLOSED_MS } from "@/lib/markets/poll";
import { useMarketFeed } from "@/lib/markets/use-market-feed";
import { href } from "@/lib/nav";
import { Skeleton } from "@/components/ui/primitives";
import { ListError } from "@/components/markets/list/list-states";
import { heatTone, layoutHeatmap, tileRoom, type HeatSectorBox, type HeatTile } from "./heatmap-layout";
import { HeatTable } from "./heat-table";

const OPEN_EVERY_MS = 60_000;
/** Until the box is measured (and in a test without layout) the map is drawn in this box. */
const FALLBACK = { w: 1000, h: 560 };

function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(FALLBACK);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}

/**
 * BIST as a heat map: each sector a block sized by its companies' market value, each company a tile inside it,
 * toned by today's move (rise ink up, fall ink down, stronger with the move; capped at 5 %). One tab stop: the arrows
 * walk the tiles, Enter opens one. The same numbers are a table under it, for anyone who cannot read colour.
 */
export function HeatmapView({ phase }: { phase: MarketPhase }) {
  const feed = useMarketFeed<MarketHeatmap>("heatmap", (api) => api.marketsHeatmap(), () => (phase === "closed" ? CLOSED_MS : OPEN_EVERY_MS));
  const { ref, size } = useBoxSize();
  const [active, setActive] = useState(0);
  const sectors = feed.data?.sectors;
  const boxes = useMemo(() => (sectors ? layoutHeatmap(sectors, size.w, size.h) : []), [sectors, size]);
  const tiles = useMemo(() => boxes.flatMap((b) => b.tiles), [boxes]);
  // A new answer may hold fewer tiles: the single tab stop stays on one that exists.
  const current = Math.max(0, Math.min(active, tiles.length - 1));

  if (!feed.data && feed.error) return <ListError message={feed.error} onRetry={() => void feed.refetch()} />;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? tiles.length - 1 : step ? Math.min(tiles.length - 1, Math.max(0, current + step)) : null;
    if (to === null) return;
    e.preventDefault();
    setActive(to);
    e.currentTarget.querySelectorAll<HTMLElement>(".mkh-tile")[to]?.focus();
  };

  return (
    <figure className="mkh" aria-labelledby="mkh-title">
      <figcaption className="mkh-head">
        <span id="mkh-title" className="mkh-title">
          BIST ısı haritası
        </span>
        <span className="mkh-note">Alan, şirketin borsadaki değeri; renk, bugünkü değişim.</span>
        <Legend />
      </figcaption>
      <div ref={ref} className="mkh-box" role="group" aria-label="Şirketler, sektör sektör. Oklarla gezin, Enter ile aç." aria-busy={!feed.data || undefined} onKeyDown={onKey}>
        {feed.data ? (
          <>
            {boxes.map((b) => (
              <SectorBlock key={b.name} box={b} />
            ))}
            {tiles.map((t, i) => (
              <Tile key={t.code} tile={t} focusable={i === current} onFocus={() => setActive(i)} />
            ))}
          </>
        ) : (
          <Skeleton className="absolute inset-0 h-full w-full" />
        )}
      </div>
      {sectors ? <HeatTable sectors={sectors} /> : null}
    </figure>
  );
}

const pos = (r: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });

function SectorBlock({ box }: { box: HeatSectorBox }) {
  return (
    <div aria-hidden className="mkh-sector" style={pos(box)}>
      {box.labelled ? (
        <span className="mkh-sector__label">
          <span className="mkh-sector__name">{box.name}</span> <span className="mkh-sector__chg">{fmtChangePct(box.change)}</span>
        </span>
      ) : null}
    </div>
  );
}

function Tile({ tile: t, focusable, onFocus }: { tile: HeatTile; focusable: boolean; onFocus: () => void }) {
  const tone = heatTone(t.change_pct);
  const room = tileRoom(t);
  const name = displayName(t.name);
  return (
    <Link
      href={href.market("bist", t.code)}
      prefetch={false}
      tabIndex={focusable ? 0 : -1}
      onFocus={onFocus}
      aria-label={`${t.code}, ${name}, ${changeWords(t.change_pct)}`}
      title={`${name} · ${fmtChangePct(t.change_pct)}`}
      data-dir={tone.dir}
      className="mkh-tile"
      style={{ ...pos(t), "--lvl": tone.level.toFixed(2) } as CSSProperties}
    >
      {room === "none" ? null : (
        <span aria-hidden className="mkh-tile__label">
          <span className="mkh-tile__code">{t.code}</span>
          {room === "both" ? <span className="mkh-tile__chg">{fmtChangePct(t.change_pct)}</span> : null}
        </span>
      )}
    </Link>
  );
}

const LEGEND_STEPS = [-5, -3, -1, 0, 1, 3, 5] as const;

function Legend() {
  return (
    <span className="mkh-legend">
      <span>{fmtChangePct(-5)}</span>
      <span aria-hidden className="mkh-legend__scale">
        {LEGEND_STEPS.map((p) => {
          const tone = heatTone(p);
          return <span key={p} data-dir={tone.dir} className="mkh-legend__step" style={{ "--lvl": tone.level.toFixed(2) } as CSSProperties} />;
        })}
      </span>
      <span>{fmtChangePct(5)}</span>
    </span>
  );
}
