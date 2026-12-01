import Link from "next/link";
import { useRef, useState } from "react";
import type { DividendTotal, Position } from "@/lib/domain";
import { fmtInt, fmtSignedFigurePct } from "@/lib/format";
import { href, ROUTES } from "@/lib/nav";
import { fmtLira, fmtSignedLira } from "@/lib/solo/words";
import { cn } from "@/lib/utils";
import { shortName } from "@/components/story/plain";
import { signTone } from "@/components/story/sign-tone";
import { titleTr } from "@/components/story/turkish";
import { Boat } from "@/components/ufuk/boat";
import { ScreenState } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { PriceAge } from "@/components/solo/price-age";
import { TickerLink } from "@/components/company/ticker-link";
import { SellForm } from "./sell-form";
import "./own-money.css";
import { dateWords, exitSentence, waterSplit } from "./param-words";
import { holdingProgress, istanbulDate, positionReturn } from "./risk-math";

/**
 * What you own, as things to read: the company first, then in one sentence how many, what you paid
 * and what it is worth; when KAPtan will suggest selling; the voyage so far. The ledger is cut by the
 * water: what is up sits above the line, what is down under it.
 */
export function Holdings({ positions, today, onChanged, dividends = [] }: { positions: readonly Position[]; today: string; onChanged?: () => void; dividends?: readonly DividendTotal[] }) {
  // "Sold all of it" is said here, not in the row: the row leaves the list once the share is gone.
  const [goneNote, setGoneNote] = useState<string | null>(null);
  const gone = goneNote ? (
    <p role="status" className="pm-row-sold">
      {goneNote}
    </p>
  ) : null;
  if (!positions.length) {
    return (
      <>
      {gone}
      <ScreenState
        kind="empty"
        title="Henüz hisse almadın."
        action={
          <Button asChild variant="secondary">
            <Link href={ROUTES.benim}>Ana sayfaya dön</Link>
          </Button>
        }
      >
        KAPtan bir şey önerdiğinde Ana sayfa’da görürsün. Onaylayıp bankana girersen burada yerini alır.
      </ScreenState>
      </>
    );
  }
  const { above, below } = waterSplit(positions);
  return (
    <section aria-labelledby="elindekiler" className="pm-ledger">
      <div className="pm-ledger-head">
        <h2 id="elindekiler" className="u-chapter text-ink">
          Elindekiler
        </h2>
        <p className="text-body text-ink-soft">Kötü bir haber gelirse KAPtan satmayı daha erken de önerebilir.</p>
      </div>
      {gone}
      <ol aria-label="Elindekiler" className="pm-rows">
        {above.map((p) => (
          <Holding key={p.id} p={p} today={today} onChanged={onChanged} onSoldAll={setGoneNote} received={dividends.find((d) => d.ticker === p.ticker)?.total_try} />
        ))}
        <li aria-hidden={below.length === 0 ? true : undefined} className="pm-waterline">
          <Boat className="pm-waterline-boat" />
          <span className="pm-waterline-text">
            {below.length === 0 ? "Su seviyesi: aldığın fiyat. Hepsi üstünde." : above.length === 0 ? "Su seviyesi: aldığın fiyat. Hepsi altında." : "Su seviyesi: aldığın fiyat"}
          </span>
        </li>
        {below.map((p) => (
          <Holding key={p.id} p={p} today={today} onChanged={onChanged} onSoldAll={setGoneNote} received={dividends.find((d) => d.ticker === p.ticker)?.total_try} />
        ))}
      </ol>
    </section>
  );
}

function Holding({ p, today, onChanged, onSoldAll, received }: { p: Position; today: string; onChanged?: () => void; onSoldAll?: (note: string) => void; received?: number }) {
  const r = positionReturn(p);
  const own = p.origin === "own";
  const worth = p.qty * p.last_price;
  const paid = p.qty * p.avg_cost;
  return (
    <li id={`elinde-${p.ticker}`} className="pm-row">
      <div className="min-w-0">
        <p className="pm-row-ticker">
          <TickerLink ticker={p.ticker} />
        </p>
        <h3 className="pm-row-name">
          {own ? (
            titleTr(shortName(p.company_name))
          ) : (
            <Link href={href.proposal(p.source_proposal)} className="pm-row-link">
              {titleTr(shortName(p.company_name))}
            </Link>
          )}
        </h3>
        <p className="pm-row-line">
          {fmtInt(p.qty)} adet aldın, {fmtLira(paid)} ödedin.
        </p>
        {received ? <p className="pm-row-line">Bu hisseden {fmtLira(received, true)} kâr payı aldın.</p> : null}
      </div>
      {own ? <div /> : <Voyage p={p} today={today} />}
      <div className="pm-row-money">
        <p className="pm-row-worth">{fmtLira(worth)}</p>
        <p className="u-caption">şimdi ediyor</p>
        <p className={cn("pm-row-gain", signTone(r))}>
          <span aria-hidden>{r >= 0 ? "▲" : "▼"}</span> {fmtSignedLira(p.unrealized_pnl)} <span className="font-medium">{fmtSignedFigurePct(r)}</span>
        </p>
      </div>
      <div className="pm-row-extra">
        <p className="pm-row-age">
          <PriceAge asOf={p.price_as_of} holding />
        </p>
        {own ? <OwnNote p={p} onChanged={onChanged} onSoldAll={onSoldAll} /> : null}
      </div>
    </li>
  );
}

/** A share the person added by hand: the plain note, and the way to write down that they sold it. */
function OwnNote({ p, onChanged, onSoldAll }: { p: Position; onChanged?: () => void; onSoldAll?: (note: string) => void }) {
  const [selling, setSelling] = useState(false);
  const [sold, setSold] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const back = () => {
    setSelling(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <>
      <p className="pm-row-note">Bunu sen ekledin; KAPtan satış önerisi vermez.</p>
      {sold ? (
        <p role="status" className="pm-row-sold">
          {sold}
        </p>
      ) : null}
      {selling ? (
        <SellForm
          position={p}
          onCancel={back}
          onSold={(left, draft) => {
            setSelling(false);
            const estimated = draft.commission.trim() ? "" : " Komisyonu yazmadın; KAPtan tahmin etti.";
            if (left) {
              setSold(`Satışı yazdım: ${draft.qty} adet. ${fmtInt(left.qty)} adet kaldı.${estimated}`);
            } else {
              const note = `Satışı yazdım: hepsi satıldı. Para nakde geçti.${estimated}`;
              if (onSoldAll) onSoldAll(note);
              else setSold(note);
            }
            onChanged?.();
          }}
        />
      ) : (
        <Button ref={button} variant="secondary" className="pm-row-sell" onClick={() => setSelling(true)} aria-label={`${p.ticker}: sattım`}>
          Sattım
        </Button>
      )}
    </>
  );
}

/** The holding's way from the day you bought to the day KAPtan plans to suggest selling: the boat is today. */
function Voyage({ p, today }: { p: Position; today: string }) {
  const h = holdingProgress(p, today);
  const sentence = exitSentence(p, today);
  return (
    <div className="pm-voyage">
      <p className={cn("pm-voyage-text", (h.dueToday || h.overdue) && "font-semibold")}>
        {sentence}
      </p>
      <div aria-hidden className="pm-voyage-track">
        <span className="pm-voyage-from">{dateWords(istanbulDate(Date.parse(p.opened_at)))}</span>
        <span className="pm-voyage-line" style={{ "--pm-at": h.fraction } as React.CSSProperties}>
          <Boat className="pm-voyage-boat" />
        </span>
        <span className="pm-voyage-to">{dateWords(p.planned_exit_date)}</span>
      </div>
    </div>
  );
}
