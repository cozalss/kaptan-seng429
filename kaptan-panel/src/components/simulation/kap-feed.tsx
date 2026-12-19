"use client";

import "./kap-feed.css";

import { useCallback, useRef, useState } from "react";
import { isApiError } from "@/lib/api/types";
import { useApi } from "@/lib/api/react";
import type { RecentNotice, SimulationInput } from "@/lib/domain/simulation";
import { fmtShortDate, fmtTime } from "@/lib/format";
import { shortName } from "@/components/story/plain";
import { titleTr } from "@/components/story/turkish";
import { Button } from "@/components/ui/button";

/** How many notices one press brings (the backend gives at most 12). */
export const FEED_SIZE = 8;

/** The route of a notice in the words of the panel (Okunanlar's filters say the same). */
export const ROUTE_TAG: Readonly<Record<string, string>> = {
  E1: "Geri alım",
  E2: "Yönetici / ortak işlemi",
  E3: "Yeni iş / ihale",
  E4: "Finansal rapor",
  llm: "Genel · türünü model tanır",
};

/** Where a simulated notice came from: a real KAP notice keeps its index, so its page at KAP stays one click away. */
export interface KapOrigin {
  index: number;
  publishedAt: string;
}

export function kapPage(index: number): string {
  return `https://www.kap.org.tr/tr/Bildirim/${index}`;
}

/** A real notice in the shape POST /simulation/run takes: the backend already checked every field against it. */
export function inputOf(n: RecentNotice): SimulationInput {
  return { ticker: n.ticker, company_name: n.company_name, subject: n.subject, title: n.title, text: n.text };
}

type Feed = { kind: "idle" } | { kind: "loading"; rows: RecentNotice[] } | { kind: "ready"; rows: RecentNotice[] } | { kind: "failed"; message: string; rows: RecentNotice[] };

/**
 * "KAP’tan getir": the newest real KAP notices that go to KAPtan's agents (GET /simulation/recent). A notice opens
 * at KAP, the official source, or goes through the real system here with one press. Nothing is fetched before the
 * press: the list is the person's choice, not a feed that keeps moving under their hand.
 */
export function KapFeed({ onPick, busy }: { onPick: (input: SimulationInput, origin: KapOrigin) => void; busy: boolean }) {
  const api = useApi();
  const [feed, setFeed] = useState<Feed>({ kind: "idle" });
  const seq = useRef(0);

  const load = useCallback(() => {
    const mine = ++seq.current;
    setFeed((f) => ({ kind: "loading", rows: f.kind === "idle" ? [] : f.rows }));
    api
      .simulationRecent(FEED_SIZE)
      .then((r) => mine === seq.current && setFeed({ kind: "ready", rows: r.notices }))
      .catch((e: unknown) => {
        if (mine !== seq.current) return;
        const message = isApiError(e) ? e.message : "KAP bildirimleri getirilemedi. Bağlantını kontrol edip yeniden dene.";
        setFeed((f) => ({ kind: "failed", message, rows: f.kind === "idle" ? [] : f.rows }));
      });
  }, [api]);

  const loading = feed.kind === "loading";
  const rows = feed.kind === "idle" ? [] : feed.rows;

  return (
    <section className="sim-kap" aria-labelledby="sim-kap-title" data-state={feed.kind}>
      <div className="sim-kap-head">
        <span className="sim-kap-mast" aria-hidden>
          <Signal live={loading} />
        </span>
        <div className="sim-kap-what">
          <p className="sim-kap-eyebrow">Canlı KAP akışı</p>
          <h3 id="sim-kap-title" className="sim-kap-title">
            Gerçek bir bildirimle dene
          </h3>
          <p className="sim-kap-lead">Son günlerde KAP’ta yayımlanan ve KAPtan’ın ajanlarına giden bildirimler. Birini seç; sistem onu KAP’taki haliyle baştan okusun.</p>
        </div>
        <Button type="button" variant={feed.kind === "idle" ? "primary" : "secondary"} size="sm" onClick={load} pending={loading} disabled={loading} className="sim-kap-fetch">
          {feed.kind === "idle" ? "KAP’tan son bildirimleri getir" : "Yenile"}
        </Button>
      </div>

      {feed.kind === "failed" ? (
        <p className="sim-kap-note sim-error" role="alert">
          {feed.message}
        </p>
      ) : null}

      {feed.kind === "ready" && rows.length === 0 ? (
        <p className="sim-kap-note">Son 10 günde, metni okunmuş ve simülasyona uygun bir KAP bildirimi yok. Hazır örneklerden birini seçebilir ya da kendin yazabilirsin.</p>
      ) : null}

      {rows.length ? (
        <>
          <ol className="sim-kap-list" aria-busy={loading || undefined} aria-label="Son KAP bildirimleri">
            {rows.map((n, i) => (
              <KapRow key={n.disclosure_index} n={n} i={i} busy={busy} onPick={onPick} />
            ))}
          </ol>
          <p className="sim-kap-note">
            Metinler KAP’taki haliyle gönderilir. İnceleme gerçek modelleri çalıştırır ama hiçbir şey kaydetmez; <span className="tabular-nums">{rows.length}</span> bildirim, en yenisi üstte.
          </p>
        </>
      ) : null}
    </section>
  );
}

function KapRow({ n, i, busy, onPick }: { n: RecentNotice; i: number; busy: boolean; onPick: (input: SimulationInput, origin: KapOrigin) => void }) {
  const company = titleTr(shortName(n.company_name));
  const tag = ROUTE_TAG[n.route] ?? n.route;
  return (
    <li className="sim-kap-row" style={{ "--i": i } as React.CSSProperties} data-route={n.route}>
      <button
        type="button"
        className="sim-kap-pick"
        disabled={busy}
        onClick={() => onPick(inputOf(n), { index: n.disclosure_index, publishedAt: n.published_at })}
        aria-label={`${n.ticker}, ${company}: ${n.title}. Simülasyonda incele`}
      >
        <span className="sim-kap-when tabular-nums">
          <span>{fmtShortDate(n.published_at)}</span>
          <span className="sim-kap-clock">{fmtTime(n.published_at)}</span>
        </span>
        <span className="sim-kap-body">
          <span className="sim-kap-line">
            <span className="code sim-kap-code">{n.ticker}</span>
            <span className="sim-kap-company">{company}</span>
          </span>
          <span className="sim-kap-notice">{n.title}</span>
          <span className="sim-kap-tag">
            <span className="sim-kap-dot" aria-hidden />
            {tag}
          </span>
        </span>
        <span className="sim-kap-go" aria-hidden>
          İncele <span className="sim-kap-arrow">→</span>
        </span>
      </button>
      <a className="sim-kap-open" href={kapPage(n.disclosure_index)} target="_blank" rel="noopener noreferrer" aria-label={`${company} bildirimini KAP’ta aç (yeni sekmede)`}>
        <span>
          KAP<span className="sim-kap-open-more">’ta aç</span>
        </span>
        <span aria-hidden>↗</span>
      </a>
    </li>
  );
}

/** A mast with three arcs: the radio a captain listens on. The arcs pulse while the notices are on their way. */
function Signal({ live }: { live: boolean }) {
  return (
    <svg viewBox="0 0 40 40" width="40" height="40" className="sim-kap-signal" data-live={live || undefined}>
      <path d="M20 21v13M15 34h10" />
      <circle cx="20" cy="18" r="2.6" />
      <path className="sim-kap-arc sim-kap-arc-1" d="M14.5 12.5a7.8 7.8 0 0 0 0 11M25.5 12.5a7.8 7.8 0 0 1 0 11" />
      <path className="sim-kap-arc sim-kap-arc-2" d="M10.6 8.6a13.3 13.3 0 0 0 0 18.8M29.4 8.6a13.3 13.3 0 0 1 0 18.8" />
      <path className="sim-kap-arc sim-kap-arc-3" d="M6.7 4.7a18.8 18.8 0 0 0 0 26.6M33.3 4.7a18.8 18.8 0 0 1 0 26.6" />
    </svg>
  );
}
