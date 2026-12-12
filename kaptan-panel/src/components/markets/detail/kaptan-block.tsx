"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { Company } from "@/lib/company/company";
import type { MarketQuote } from "@/lib/domain/markets";
import type { DisclosureListItem } from "@/lib/domain/disclosure";
import { useApiQuery } from "@/lib/api/react";
import { ApiError } from "@/lib/api/types";
import { fmtInt } from "@/lib/format";
import { marketClock } from "@/lib/markets/time";
import { href, ROUTES } from "@/lib/nav";
import { fmtLira, fmtSignedLira } from "@/lib/solo/words";
import { cn } from "@/lib/utils";
import { useDesk } from "@/components/shell/desk-state";
import { followingSentence } from "@/components/company/company-words";
import { kapUrl, plainSaid, whatKaptanDid, type CardFate } from "@/components/disclosures/reading-words";
import { signTone } from "@/components/story/sign-tone";
import { locative } from "@/components/story/turkish";
import { SkeletonLines } from "@/components/ui/primitives";

const SHOWN = 3;

function unknownAsNull(e: unknown): null {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
}

/** "bugün 09:12", "dün 18:40", "Cuma 10:05", "31 Ara 18:10". */
export function disclosureWhen(publishedAt: string, nowMs: number): string {
  const clock = marketClock(publishedAt, nowMs);
  return /^\d/.test(clock) ? `bugün ${clock}` : clock;
}

/**
 * "KAPtan bu şirkette ne gördü?": the BIST share seen through KAPtan, in three short parts. A proposal waiting for you
 * (a link to it, never a button that trades), what you hold, and the three newest KAP disclosures with KAPtan's plain
 * reading. The rest of the story is on the company page, one link away; nothing here is a second copy of it.
 */
export function KaptanBlock({ q, nowMs }: { q: MarketQuote; nowMs: number }) {
  // A BIST share KAPtan keeps no record of answers 404: that is a plain fact about the share, not a failure.
  const company = useApiQuery((api) => api.company(q.code, "1m").catch(unknownAsNull), [q.code]);
  if (company.data === null) {
    return (
      <section className="md-side-sec" aria-labelledby="md-kaptan">
        <h2 id="md-kaptan" className="md-side-title">
          KAPtan bu şirkette ne gördü?
        </h2>
        <p className="md-line-head md-line-head--quiet">KAPtan’ın bu şirket için bir kaydı yok; burada yalnızca fiyatını görüyorsun.</p>
      </section>
    );
  }
  return (
    <section className="md-side-sec" aria-labelledby="md-kaptan">
      <h2 id="md-kaptan" className="md-side-title">
        KAPtan bu şirkette ne gördü?
      </h2>
      <ProposalLine q={q} following={company.data?.following ?? null} nowMs={nowMs} />
      {company.data ? (
        <CompanyParts c={company.data} nowMs={nowMs} />
      ) : company.error ? (
        <p className="md-quiet">
          Bu şirketin KAPtan kayıtlarını şu an getiremedim.{" "}
          <button type="button" className="md-retry" onClick={() => void company.refetch()}>
            Yeniden dene
          </button>
        </p>
      ) : (
        <SkeletonLines lines={4} />
      )}
      <Link href={href.company(q.code)} className="co-link md-side-link">
        Şirket sayfası →
      </Link>
    </section>
  );
}

function ProposalLine({ q, following, nowMs }: { q: MarketQuote; following: Company["following"] | null; nowMs: number }) {
  const { pending } = useDesk();
  const card = pending.find((c) => c.ticker === q.code);
  if (card) {
    return (
      <div className="md-line" data-tone="brand">
        <p className="md-line-head">Bekleyen bir önerin var: {card.side === "sell" ? "SAT" : "AL"}.</p>
        <p className="md-line-sub">{locative(disclosureWhen(card.created_at, nowMs))} geldi; onay bekliyor.</p>
        <Link href={href.proposal(card.proposal_id)} className="co-link">
          Öneriyi aç →
        </Link>
      </div>
    );
  }
  if (q.kaptan?.pending_proposal) {
    return (
      <div className="md-line" data-tone="brand">
        <p className="md-line-head">Bekleyen bir önerin var.</p>
        <Link href={ROUTES.oneriler} className="co-link">
          Önerilere bak →
        </Link>
      </div>
    );
  }
  const quiet = following && !following.in_universe ? followingSentence(following) : "Şu an bu şirket için bir öneri yok.";
  return <p className="md-line-head md-line-head--quiet">{quiet}</p>;
}

function CompanyParts({ c, nowMs }: { c: Company; nowMs: number }) {
  const fate = useMemo(() => {
    const m = new Map<number, CardFate>();
    for (const d of c.decisions) if (d.decision === "suggested" && d.approval_status) m.set(d.disclosure_index, { status: d.approval_status as CardFate["status"], side: d.side ?? "buy" });
    return m;
  }, [c.decisions]);
  const newest = c.disclosures.slice(0, SHOWN);
  return (
    <>
      {c.position ? (
        <div className="md-line">
          <p className="md-line-head">
            {fmtInt(c.position.qty)} adet sende; ortalama {fmtLira(c.position.avg_cost, true)} ödedin.
          </p>
          {c.position.gain_try !== null ? <p className={cn("md-line-sub tabular-nums", signTone(c.position.gain_try))}>Şimdiye kadar {fmtSignedLira(c.position.gain_try)}</p> : null}
          <Link href={`${ROUTES.portfoy}#elinde-${c.ticker}`} className="co-link">
            Param’da gör →
          </Link>
        </div>
      ) : null}
      <h3 className="md-sub">Son KAP duyuruları</h3>
      {newest.length === 0 ? (
        <p className="md-quiet">Bu şirketin okuduğum bir duyurusu yok.</p>
      ) : (
        <ol className="md-kap">
          {newest.map((d) => (
            <KapRow key={d.disclosure_index} d={d} card={fate.get(d.disclosure_index) ?? null} nowMs={nowMs} />
          ))}
        </ol>
      )}
    </>
  );
}

function KapRow({ d, card, nowMs }: { d: DisclosureListItem; card: CardFate | null; nowMs: number }) {
  const url = kapUrl(d);
  const when = disclosureWhen(d.published_at, nowMs);
  return (
    <li className="md-kap-row">
      <p className="md-kap-when">
        <time dateTime={d.published_at}>{when}</time>
        {when.startsWith("bugün") ? <span className="md-new">yeni</span> : null}
      </p>
      <p className="md-kap-said">{plainSaid(d)}</p>
      <p className="md-kap-did">{whatKaptanDid(d, card)}</p>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="co-link" aria-label="Duyuruyu KAP’ta aç (yeni sekmede)">
          KAP’ta aç ↗
        </a>
      ) : null}
    </li>
  );
}
