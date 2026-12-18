"use client";

import "./wallet-opening.css";

import { smoothArea, smoothPath } from "@/components/ui/curve";
import { Banknote, Eye, EyeOff, History, Plus, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useNow } from "@/lib/clock";
import { fmtPct, fmtSignedFigurePct } from "@/lib/format";
import { ADD_MONEY_HASH, MOVEMENTS_HASH } from "@/lib/solo/money-links";
import { ROUTES } from "@/lib/nav";
import { istanbulDay } from "@/lib/session-day";
import type { EquityPoint, Overview } from "@/lib/solo/overview";
import { liraParts } from "@/lib/solo/words";
import { filterPeriod, PERIOD_LABEL, PERIODS, periodIsDistinct, type Period } from "@/lib/solo/period";
import { isTradingDay } from "@/lib/time";
import { Boat } from "@/components/ufuk/boat";
import { Figure } from "@/components/ui/figure";
import { PriceAge } from "@/components/solo/price-age";
import { isFlat } from "@/components/solo/money-hero";
import { daySentence, differenceWords, todayAmount, type DayMood } from "@/components/solo/horizon";

/** The line's box in viewBox units; the boat sits at the right end, so the line stops short of the edge. */
const W = 300;
const H = 64;
const LINE_END = 0.86;
const PAD_Y = 6;

export interface Spark {
  /** The money line, in viewBox units. */
  line: string;
  /** The area between the line and the waterline (filled green above, claret below by clipping). */
  area: string;
  /** The waterline (where the person started), in viewBox units. */
  waterY: number;
  /** Today's point, as fractions of the box (for the boat, which is HTML so it never stretches). */
  end: { x: number; y: number };
}

/** The money line in a small box, with the starting amount as the waterline. Null under two points. Pure. */
export function sparkGeometry(points: readonly EquityPoint[], capitalStart: number): Spark | null {
  if (points.length < 2) return null;
  const values = points.map((p) => p.equity);
  const lo = Math.min(capitalStart, ...values);
  const hi = Math.max(capitalStart, ...values);
  const span = hi - lo || 1;
  const y = (v: number) => PAD_Y + (1 - (v - lo) / span) * (H - 2 * PAD_Y);
  const x = (i: number) => (i / (points.length - 1)) * W * LINE_END;
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  const line = smoothPath(pts);
  const last = values[values.length - 1] ?? capitalStart;
  const waterY = y(capitalStart);
  const area = smoothArea(pts, waterY);
  return { line, area, waterY, end: { x: LINE_END, y: y(last) / H } };
}

const MOOD_MARK: Partial<Record<DayMood, string>> = { up: "▲", down: "▼" };

/** "▲ 2.135 ₺ · %0,21 bugün", or the plain word for a closed, flat, unknown or first day. */
function DayChange({ equityNow, todayPct, started }: { equityNow: number; todayPct: number | null; started: boolean }) {
  const now = useNow(60_000);
  const tradingDay = now === null || isTradingDay(istanbulDay(now));
  const s = daySentence({ equityNow, todayPct, tradingDay, started });
  if ((s.mood === "up" || s.mood === "down") && todayPct !== null) {
    return (
      <p className="hm-money-day hm-chip" data-mood={s.mood}>
        <span aria-hidden>{MOOD_MARK[s.mood]} </span>
        <span className="sr-only">{s.mood === "up" ? "Bugün arttı: " : "Bugün azaldı: "}</span>
        <Figure value={Math.abs(todayAmount(equityNow, todayPct))} kind="lira" />{" "}<span className="hm-money-pct">{fmtSignedFigurePct(todayPct)}</span>
        <span aria-hidden> bugün</span>
      </p>
    );
  }
  const words: Record<DayMood, string> = {
    up: "",
    down: "",
    flat: "Bugün yerinde duruyor.",
    closed: "Borsa bugün kapalı; paran yerinde.",
    unknown: "Bugünün rakamları henüz gelmedi.",
    new: "Henüz hisse yok; paranın hepsi nakit.",
  };
  return <p className="hm-money-day">{words[s.mood]}</p>;
}

/** The eye's choice stays on this device: a person who hides the amounts finds them hidden next time. */
const HIDDEN_KEY = "kaptan.wallet.hidden";
const hiddenListeners = new Set<() => void>();
let hiddenNow: boolean | null = null;

function readHidden(): boolean {
  if (hiddenNow === null) {
    try {
      hiddenNow = window.localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {
      hiddenNow = false; // storage is blocked: the choice lasts for this visit only
    }
  }
  return hiddenNow;
}

function writeHidden(next: boolean) {
  hiddenNow = next;
  try {
    window.localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
  } catch {
    // kept in memory
  }
  hiddenListeners.forEach((l) => l());
}

function subscribeHidden(onChange: () => void) {
  hiddenListeners.add(onChange);
  return () => {
    hiddenListeners.delete(onChange);
  };
}

/** "1.300,00 ₺": the wallet's rows keep the kuruş, like its total. */
function Amount({ value, hidden }: { value: number; hidden: boolean }) {
  if (hidden) return <Masked />;
  const { whole, cents } = liraParts(value);
  return <>{`${whole},${cents} ₺`}</>;
}

function Masked() {
  return (
    <>
      <span aria-hidden>••••</span>
      <span className="sr-only">Gizli</span>
    </>
  );
}

function Row({ icon, label, mood, children }: { icon: ReactNode; label: string; mood?: "up" | "down"; children: ReactNode }) {
  return (
    <div className="hm-wallet-row">
      <dt>
        {icon}
        {label}
      </dt>
      <dd data-mood={mood}>{children}</dd>
    </div>
  );
}

/**
 * "Cüzdanım": the money as a stitched leather wallet. The total, what is cash and what is in shares, today's
 * move and the money's line once there is one, and the ways on: add money, the movements, Param. The eye
 * hides every amount on this device.
 */
const PERIOD_WORD: Readonly<Record<Period, string>> = { "1A": "1 ay", "3A": "3 ay", Tümü: "Tümü" };

export function MoneyCard({ overview, todayPct }: { overview: Overview; todayPct: number | null }) {
  const { whole, cents } = liraParts(overview.equity_now);
  const [period, setPeriod] = useState<Period>("Tümü");
  const clip = useId().replace(/:/g, "");
  const points = useMemo(() => filterPeriod(overview.equity_series, period), [overview.equity_series, period]);
  const spark = useMemo(() => sparkGeometry(points, overview.capital_start), [points, overview.capital_start]);
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, () => false);
  const started = overview.equity_series.length >= 2 || overview.allocations.length > 0;
  const invested = overview.allocations.reduce((sum, a) => sum + a.amount, 0);
  const noShares = overview.allocations.length === 0;
  const gain = Math.round(overview.pnl_abs);
  // A line only says something once the money has moved: a flat or one-day line and its range pills stay hidden.
  const moved = !isFlat(overview.equity_series);
  return (
    <section aria-labelledby="paran-su-an" className="hm-money-wrap">
      <div className="hm-money">
        <span aria-hidden className="hm-wallet-strap" />
        <div className="hm-wallet-head">
          <h2 id="paran-su-an" className="hm-money-label">
            <Wallet aria-hidden size={20} strokeWidth={1.75} />
            Cüzdanım
          </h2>
          {overview.equity_now > 0 ? <p className="hm-wallet-pill">Nakit: {fmtPct(overview.cash / overview.equity_now, 0)}</p> : null}
        </div>
        <p className="hm-money-about">Toplam Bakiye</p>
        <div className="hm-wallet-total">
          <p className="hm-money-total" data-testid="toplam-para">
            {hidden ? (
              <Masked />
            ) : (
              <>
                <Figure value={Number(whole.replace(/\D/g, ""))} kind="int" />
                <span className="hm-money-minor">,{cents}</span>
                <span className="hm-money-minor hm-money-lira">₺</span>
              </>
            )}
          </p>
          <button type="button" className="hm-wallet-eye" aria-pressed={hidden} aria-label="Tutarları gizle" onClick={() => writeHidden(!hidden)}>
            {hidden ? <EyeOff aria-hidden size={18} /> : <Eye aria-hidden size={18} />}
          </button>
        </div>
        <dl className="hm-wallet-pocket">
          <Row icon={<Banknote aria-hidden size={16} />} label="Nakit Kasa">
            <Amount value={overview.cash} hidden={hidden} />
          </Row>
          <Row icon={<TrendingUp aria-hidden size={16} />} label="Hisseler">
            <Amount value={invested} hidden={hidden} />
          </Row>
          {noShares ? null : (
            <Row icon={<History aria-hidden size={16} />} label="Başladığından beri" mood={gain > 0 ? "up" : gain < 0 ? "down" : undefined}>
              {hidden ? <Masked /> : gain === 0 ? "Değişim yok" : <Figure value={overview.pnl_abs} kind="signedLira" />}
            </Row>
          )}
        </dl>
        {noShares ? (
          <p className="hm-money-status hm-money-status--new">Henüz hisse yok, paranın tamamı nakitte. Öneri gelince burada değişimi görürsün.</p>
        ) : hidden ? null : (
          <>
            <DayChange equityNow={overview.equity_now} todayPct={todayPct} started={started} />
            <p className="hm-money-status">{differenceWords(overview.equity_now, overview.capital_start)}</p>
          </>
        )}
        {spark && moved ? (
          <div className="hm-spark" aria-hidden>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="hm-spark-svg" focusable="false">
              <defs>
                <clipPath id={`${clip}-up`}>
                  <rect x={0} y={0} width={W} height={spark.waterY} />
                </clipPath>
                <clipPath id={`${clip}-down`}>
                  <rect x={0} y={spark.waterY} width={W} height={H} />
                </clipPath>
              </defs>
              <path d={spark.area} className="hm-spark-fill hm-spark-fill--up" clipPath={`url(#${clip}-up)`} />
              <path d={spark.area} className="hm-spark-fill hm-spark-fill--down" clipPath={`url(#${clip}-down)`} />
              <line x1={0} x2={W} y1={spark.waterY} y2={spark.waterY} className="hm-spark-water" vectorEffect="non-scaling-stroke" />
              <path d={spark.line} className="hm-spark-line" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="hm-spark-at" style={{ left: `${(spark.end.x * 100).toFixed(2)}%`, top: `${(spark.end.y * 100).toFixed(2)}%` }}>
              <Boat className="hm-spark-boat" />
            </span>
          </div>
        ) : null}
        {moved ? (
          <div role="group" aria-label="Dönem" className="hm-pills">
            {PERIODS.map((p) => {
              const distinct = periodIsDistinct(overview.equity_series, p);
              return (
                <button key={p} type="button" className="hm-pill" aria-pressed={period === p} disabled={!distinct} aria-label={distinct ? PERIOD_LABEL[p] : `${PERIOD_LABEL[p]}: henüz bu kadar uzun bir geçmiş yok`} onClick={() => setPeriod(p)}>
                  {PERIOD_WORD[p]}
                </button>
              );
            })}
          </div>
        ) : null}
        {noShares ? null : <PriceAge asOf={overview.prices_as_of} className="hm-money-age" />}
        <div className="hm-money-foot">
          <Link href={`${ROUTES.portfoy}${ADD_MONEY_HASH}`} className="hm-wallet-action" data-opens-wallet="">
            <Plus aria-hidden size={14} />
            Para Ekle
          </Link>
          <Link href={`${ROUTES.portfoy}${MOVEMENTS_HASH}`} className="hm-wallet-action" data-opens-wallet="">
            <History aria-hidden size={14} />
            İşlem Geçmişi
          </Link>
          <Link href={ROUTES.portfoy} className="hm-money-link" data-opens-wallet="">
            Param’da Gör <span aria-hidden>→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
