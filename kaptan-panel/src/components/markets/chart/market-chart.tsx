"use client";

import "./chart.css";

import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";
import { signTone } from "@/components/story/sign-tone";
import { chartGeometry, type ChartGeometry } from "./chart-geometry";
import { ChartInk } from "./chart-ink";
import { chartBaseline, indexAtFraction, stepIndex, type Baseline, type ChartPoint, type ChartRange, type PlotBox } from "./chart-math";
import { axisEndLabels, baselineName, chartSummary, needsWideTimes, periodParts, pointTime, RANGE_NAME, scrubLine, type PriceFormat } from "./chart-words";
import { ChartState } from "./chart-state";
import { KapMarkers } from "./kap-markers";
import type { ChartEvent } from "./kap-events";
import { useBoxSize } from "./use-box-size";

const FALLBACK_BOX = { w: 640, h: 240 };
const PAD_X = 6;
const PAD_Y = 14;

export interface MarketChartProps {
  range: ChartRange;
  /** Oldest first; null while the first answer for this range is on its way. */
  points: readonly ChartPoint[] | null;
  prevClose: number | null;
  /** KAP disclosures (BIST shares only). */
  events?: readonly ChartEvent[];
  /** The newest price (the quote): the change line and the reactions run to it. */
  latest: ChartPoint | null;
  fmt: PriceFormat;
  /** Crypto: its "day" is the last 24 hours. */
  alwaysOpen: boolean;
  /** What to say when the range has fewer than two prices. */
  emptyText: string;
  /** A quiet note under the chart (a short history). */
  note?: string | null;
  error?: string | null;
  /** The failure is the price source being down for a while: said calmly, in its own words. */
  errorCalm?: boolean;
  onRetry?: () => void;
  busy?: boolean;
  /**
   * The page already prints the day's change beside the price: on 1G the readout then holds a short hint instead of
   * saying the same figures twice.
   */
  dayChangeShown?: boolean;
  /** The instrument can carry KAP pins (a BIST share): the axis keeps their row even when a range has none. */
  pins?: boolean;
}

/**
 * The price over a range, in the app's horizon language: an ink line over engraved hatching, read against one
 * waterline (yesterday's close on 1G, the range's first price otherwise). Over the line a readout gives the range's
 * change; while you scrub (pointer, touch drag, or the arrow keys on the focused line) it gives the picked point's
 * time, price and change instead. A screen reader hears the slider's value text as it moves and a summary when a
 * touch scrub ends. BIST shares carry their KAP disclosures as pins under the time axis. The range buttons
 * (`RangeTabs`) sit outside it, so a range change that remounts the chart never takes the focus away from them.
 */
export function MarketChart(props: MarketChartProps) {
  const { points: raw, note, error, errorCalm, onRetry, emptyText, busy, pins = false } = props;
  // A missing price (NaN, Infinity) is left out: the scale, the slider and the words all read the same points.
  const points = useMemo(() => (raw === null || raw.every((p) => Number.isFinite(p.v)) ? raw : raw.filter((p) => Number.isFinite(p.v))), [raw]);
  const ready = points !== null && points.length >= 2;
  return (
    <figure className="mc-chart" data-pins={pins || undefined} aria-busy={busy || undefined}>
      {ready ? <ChartBody {...props} points={points} /> : <ChartState loading={points === null && !error} error={error ?? null} errorCalm={errorCalm} onRetry={onRetry} emptyText={emptyText} />}
      {note && ready ? <figcaption className="mc-note">{note}</figcaption> : null}
    </figure>
  );
}

function ChartBody({ range, points, prevClose, events = [], latest, fmt, alwaysOpen, dayChangeShown = false }: MarketChartProps & { points: readonly ChartPoint[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const size = useBoxSize(boxRef, FALLBACK_BOX);
  const box: PlotBox = useMemo(() => ({ w: size.w, h: size.h, padX: PAD_X, padY: PAD_Y }), [size.w, size.h]);
  const base = useMemo(() => chartBaseline(range, prevClose, points), [range, prevClose, points]);
  const geo = useMemo(() => chartGeometry(points, base, box), [points, base, box]);
  const xs = useMemo(() => geo.xy.map((p) => p.x), [geo]);
  const [scrub, setScrub] = useState<number | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  // The live region's words; `n` flips a trailing no-break space so the same sentence twice is announced twice.
  const [said, setSaid] = useState({ text: "", n: 0 });
  const say = useCallback((text: string) => setSaid((s) => ({ text, n: s.n + 1 })), []);
  const pressed = useRef(false);
  const summaryId = useId();
  const n = points.length;
  const first = points[0]!;
  const last = points[n - 1]!;
  const wide = needsWideTimes(range, first.t, last.t);
  const [fromLabel, toLabel] = axisEndLabels(range, first.t, last.t);
  const lineAt = useCallback((i: number) => scrubLine(pointTime(range, points[i]!.t, wide), points[i]!.v, base, fmt, alwaysOpen), [range, points, wide, base, fmt, alwaysOpen]);
  const onActive = useCallback((i: number | null) => setGuide(i), []);

  const indexAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return indexAtFraction(r.width > 0 ? (e.clientX - r.left) / r.width : 1, n, box);
  };
  const pointer = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse") return;
      pressed.current = true;
      setScrub(indexAt(e));
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" || pressed.current) setScrub(indexAt(e));
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      if (!pressed.current) return;
      pressed.current = false;
      const i = indexAt(e);
      if (i !== null) say(lineAt(i));
      setScrub(null);
    },
    onPointerLeave: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse") setScrub(null);
    },
    onPointerCancel: () => {
      pressed.current = false;
      setScrub(null);
    },
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      if (scrub !== null) e.preventDefault();
      setScrub(null);
      return;
    }
    const next = stepIndex(e.key, scrub, n);
    if (next === null) return;
    e.preventDefault();
    setScrub(next);
  };
  const shown = scrub ?? n - 1;

  return (
    <>
      <Readout scrubText={scrub === null ? null : lineAt(scrub)} hint={range === "1g" && dayChangeShown} range={range} base={base} latest={latest?.v ?? last.v} fmt={fmt} alwaysOpen={alwaysOpen} />
      <div className="mc-plot">
        <div
          ref={boxRef}
          className="mc-box"
          role="slider"
          tabIndex={0}
          aria-label={`Fiyat çizgisi, ${RANGE_NAME[range]}`}
          aria-describedby={summaryId}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={shown}
          aria-valuetext={lineAt(shown)}
          onKeyDown={onKeyDown}
          onBlur={() => setScrub(null)}
          {...pointer}
        >
          <div key={range} className="mc-ink-wrap">
            <ChartInk geo={geo} w={size.w} h={size.h} />
          </div>
          <Marks geo={geo} scrub={scrub} guide={guide} />
        </div>
        <Gutter geo={geo} base={base} fmt={fmt} alwaysOpen={alwaysOpen} />
        {events.length > 0 ? (
          <KapMarkers points={points} events={events} xs={xs} width={size.w} range={range} wide={wide} latest={latest} fmt={fmt} onActive={onActive} />
        ) : (
          <div aria-hidden className="mc-rail mc-rail--bare" />
        )}
        <p aria-hidden className="mc-ends">
          <span>{fromLabel}</span>
          <span>{toLabel}</span>
        </p>
      </div>
      <p id={summaryId} className="sr-only">
        {chartSummary(
          range,
          points.map((p) => p.v),
          fmt,
          alwaysOpen,
        )}
      </p>
      <p className="sr-only" aria-live="polite">
        {said.text}
        {said.text && said.n % 2 === 0 ? "\u00a0" : null}
      </p>
    </>
  );
}

interface ReadoutProps {
  scrubText: string | null;
  hint: boolean;
  range: ChartRange;
  base: Baseline | null;
  latest: number;
  fmt: PriceFormat;
  alwaysOpen: boolean;
}

function Readout({ scrubText, hint, range, base, latest, fmt, alwaysOpen }: ReadoutProps) {
  const parts = hint ? null : periodParts(range, base, latest, fmt, alwaysOpen);
  return (
    <p className="mc-readout" data-scrub={scrubText !== null || undefined}>
      {scrubText !== null ? (
        <span className="mc-readout-scrub tabular-nums">{scrubText}</span>
      ) : hint ? (
        <span className="mc-readout-hint">
          <span className="mc-hint-fine">Bir anın fiyatını görmek için çizginin üstünde gez.</span>
          <span className="mc-hint-touch">Bir anın fiyatı için çizgide parmağını kaydır.</span>
        </span>
      ) : parts ? (
        <>
          <span>{parts.lead}</span> <b className={cn("tabular-nums", signTone(parts.ratio))}>{parts.figures}</b>
        </>
      ) : (
        <span>&nbsp;</span>
      )}
    </p>
  );
}

/** The last point's disc, the scrub's rule and dot, and a disclosure's guide: all moved by transform. */
function Marks({ geo, scrub, guide }: { geo: ChartGeometry; scrub: number | null; guide: number | null }) {
  const end = geo.xy.at(-1);
  const at = scrub === null ? null : geo.xy[scrub];
  const lead = guide === null ? null : geo.xy[guide];
  return (
    <>
      {lead ? (
        <>
          <span aria-hidden className="mc-guide" style={{ top: `${lead.y}px`, transform: `translateX(${lead.x}px)` }} />
          <span aria-hidden className="mc-dot mc-dot--guide" style={{ transform: `translate(${lead.x}px, ${lead.y}px)` }} />
        </>
      ) : null}
      {end ? <span aria-hidden className="mc-dot mc-dot--end" style={{ transform: `translate(${end.x}px, ${end.y}px)` }} /> : null}
      {at ? (
        <>
          <span aria-hidden className="mc-cross" style={{ transform: `translateX(${at.x}px)` }} />
          <span aria-hidden className="mc-dot" style={{ transform: `translate(${at.x}px, ${at.y}px)` }} />
        </>
      ) : null}
    </>
  );
}

/** The scale, read off a right gutter (labels never sit on the line): the high, the low and the waterline. */
function Gutter({ geo, base, fmt, alwaysOpen }: { geo: ChartGeometry; base: Baseline | null; fmt: PriceFormat; alwaysOpen: boolean }) {
  return (
    <div aria-hidden className="mc-gutter">
      {geo.ticks.map((t) =>
        t.water && base ? (
          <span key="water" className="mc-tick mc-tick--water" style={{ top: `${t.y}px` }}>
            <small>{baselineName(base.kind, alwaysOpen)}</small>
            {fmt(t.value)}
          </span>
        ) : (
          <span key={`t-${t.value}`} className="mc-tick" style={{ top: `${t.y}px` }}>
            {fmt(t.value)}
          </span>
        ),
      )}
    </div>
  );
}
