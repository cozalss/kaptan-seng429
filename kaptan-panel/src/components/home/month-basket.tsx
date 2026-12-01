"use client";

import Link from "next/link";
import { useApiQuery } from "@/lib/api/react";
import { changeLine, HONEST_NOTE, STATUS_WORD, whenLine } from "@/lib/basket/words";
import type { BasketStatus } from "@/lib/domain/basket";
import { fmtPct } from "@/lib/format";
import { href } from "@/lib/nav";
import { titleTr } from "@/lib/solo/words";
import { ErrorState, SkeletonLines } from "@/components/ui/primitives";
import { BlockHead } from "./block-head";

const ABOUT = "Ayda bir değişen kurallı sepet: son bir yılda yükselen ve sakin seyreden 10 hisse, eşit pay.";

function Badge({ status }: { status: BasketStatus | "left" }) {
  return (
    <span className="hm-basket-badge" data-status={status}>
      {STATUS_WORD[status]}
    </span>
  );
}

/**
 * "Bu ayın 10 hissesi": the frozen monthly rule's list (momentum + calm, the 200 most traded, equal weight), each
 * marked new or kept against last month, the ones that left, and the one honest line. No money amounts.
 */
export function MonthBasket() {
  const q = useApiQuery((api) => api.monthBasket(), []);
  const b = q.data;
  return (
    <section aria-labelledby="ayin-hisseleri" className="hm-block hm-basket" data-testid="ayin-hisseleri">
      <BlockHead id="ayin-hisseleri" label="Bu ayın 10 hissesi" about={ABOUT} />
      {q.loading && !b ? (
        <SkeletonLines lines={4} />
      ) : !b ? (
        <ErrorState message={q.error ?? "Liste alınamadı."} onRetry={() => void q.refetch()} />
      ) : b.items.length === 0 ? (
        <p className="hm-quiet">{b.data_note_tr ?? "Bu ay için liste henüz yok."}</p>
      ) : (
        <>
          <p className="hm-basket-when">
            {whenLine(b)} {changeLine(b)}
          </p>
          <ol className="hm-basket-list" aria-label="Bu ayın hisseleri">
            {b.items.map((i) => (
              <li key={i.ticker} className="hm-basket-row">
                <Link href={href.company(i.ticker)} className="hm-basket-name">
                  <span className="hm-basket-ticker">{i.ticker}</span> {titleTr(i.name)}
                </Link>
                <span className="hm-basket-weight">{fmtPct(i.weight, 0)}</span>
                <Badge status={i.status} />
              </li>
            ))}
          </ol>
          {b.left.length ? (
            <div>
              <p className="hm-mini-label" id="ayin-cikanlar">
                Geçen aydan çıkanlar
              </p>
              <ul className="hm-basket-left" aria-labelledby="ayin-cikanlar">
                {b.left.map((l) => (
                  <li key={l.ticker}>
                    <span className="hm-basket-ticker">{l.ticker}</span> {titleTr(l.name)} <Badge status="left" />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {b.data_note_tr ? <p className="hm-quiet">{b.data_note_tr}</p> : null}
        </>
      )}
      <p className="hm-basket-note" data-testid="sepet-notu">
        {HONEST_NOTE}
      </p>
    </section>
  );
}
