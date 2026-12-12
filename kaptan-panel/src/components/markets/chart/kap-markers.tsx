"use client";

import { memo, useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { signTone } from "@/components/story/sign-tone";
import { clusterByGap, type ChartPoint, type ChartRange } from "./chart-math";
import { eventTime, reactionLine, type PriceFormat } from "./chart-words";
import { eventWord, isSignal, placeEvents, sinceReaction, type ChartEvent } from "./kap-events";

/** Markers closer than this (px) share one pin: each pin keeps a full 44 px touch target. */
const MARKER_GAP = 44;
/** A pin lists at most this many disclosures; the rest are counted. */
const MAX_LISTED = 4;

interface Pin {
  x: number;
  /** The point the guide line runs up to (the newest disclosure's). */
  index: number;
  events: ChartEvent[];
  signal: boolean;
}

function pinsFor(points: readonly ChartPoint[], events: readonly ChartEvent[], xs: readonly number[]): Pin[] {
  const placed = placeEvents(points, events);
  const at = placed.map((p) => xs[p.index] ?? 0);
  return clusterByGap(at, MARKER_GAP).map((members) => {
    const group = members.map((m) => placed[m]!);
    const left = at[members[0]!]!;
    const right = at[members.at(-1)!]!;
    const newest = group.at(-1)!;
    return { x: (left + right) / 2, index: newest.index, events: group.map((g) => g.event).reverse(), signal: group.some((g) => isSignal(g.event.event_type)) };
  });
}

/** Below this plot width a note cannot sit beside its pin: it is laid over the plot from the nearer edge. */
const SIDE_ROOM = 480;

/**
 * Where a pin's note opens: beside the pin, away from the guide it draws, on a wide plot; across the whole chart on a
 * narrow one (a phone), where a note hung from a pin near either edge would run off the screen.
 */
export function tipAlign(x: number, width: number): "left" | "right" | "span" {
  if (width < SIDE_ROOM) return "span";
  return x > width / 2 ? "left" : "right";
}

interface KapMarkersProps {
  points: readonly ChartPoint[];
  events: readonly ChartEvent[];
  /** x (px) of every point, from the drawing. */
  xs: readonly number[];
  width: number;
  range: ChartRange;
  wide: boolean;
  latest: ChartPoint | null;
  fmt: PriceFormat;
  /** The point whose disclosure is open (a guide is drawn up to it), or null. */
  onActive: (index: number | null) => void;
}

/**
 * The share's KAP disclosures as pins hanging under the time axis, on the first price after each was published.
 * A pin is a button: hover or focus opens a note with the title, KAPtan's class in plain words and how the price
 * moved since ("Yayımlandığından beri"); Escape closes it. Pins that would overlap share one and count.
 */
export const KapMarkers = memo(function KapMarkers({ points, events, xs, width, range, wide, latest, fmt, onActive }: KapMarkersProps) {
  const pins = useMemo(() => pinsFor(points, events, xs), [points, events, xs]);
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  const show = (i: number | null) => {
    setOpen(i);
    onActive(i === null ? null : (pins[i]?.index ?? null));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || open === null) return;
    e.stopPropagation();
    show(null);
  };
  return (
    <ul className="mc-rail" aria-label="Çizgideki KAP duyuruları" style={{ "--mc-plot-w": `${width}px` } as CSSProperties}>
      {pins.map((pin, i) => {
        const tipId = `${base}-tip-${i}`;
        const align = tipAlign(pin.x, width);
        const one = pin.events.length === 1;
        return (
          <li key={`${pin.index}-${pin.events[0]!.disclosure_index}`} className="mc-pin-slot" style={{ left: `${pin.x}px`, "--mc-pin-x": `${pin.x}px` } as CSSProperties} onMouseEnter={() => show(i)} onMouseLeave={() => show(null)}>
            <button
              type="button"
              className="mc-pin"
              data-signal={pin.signal || undefined}
              data-open={open === i || undefined}
              aria-label={one ? `KAP duyurusu: ${pin.events[0]!.title}` : `${pin.events.length} KAP duyurusu`}
              aria-describedby={tipId}
              onFocus={() => show(i)}
              onBlur={() => show(null)}
              onKeyDown={onKey}
            >
              <span aria-hidden className="mc-pin-stem" />
              <span aria-hidden className="mc-pin-head">
                {one ? null : pin.events.length}
              </span>
            </button>
            <div role="tooltip" id={tipId} className="mc-tip" data-align={align} hidden={open !== i}>
              {pin.events.slice(0, MAX_LISTED).map((e) => (
                <EventNote key={e.disclosure_index} e={e} points={points} latest={latest} range={range} wide={wide} fmt={fmt} />
              ))}
              {pin.events.length > MAX_LISTED ? <p className="mc-tip-more">ve {pin.events.length - MAX_LISTED} duyuru daha</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
});

function EventNote({ e, points, latest, range, wide, fmt }: { e: ChartEvent; points: readonly ChartPoint[]; latest: ChartPoint | null; range: ChartRange; wide: boolean; fmt: PriceFormat }) {
  const reaction = sinceReaction(points, e.t, latest);
  const words = reaction ? reactionLine(reaction, range, wide, fmt) : null;
  return (
    <div className="mc-tip-item">
      <p className="mc-tip-time">{eventTime(e.t)}</p>
      <p className="mc-tip-title">{e.title}</p>
      <p className="mc-tip-class">
        <span aria-hidden className="mc-tip-dot" data-signal={isSignal(e.event_type) || undefined} />
        KAPtan: {eventWord(e.event_type)}
      </p>
      {words && reaction ? (
        <p className="mc-tip-react">
          <b className={cn("tabular-nums", signTone(reaction.ratio))}>{words.head}</b>
          <span className="tabular-nums">{words.sub}</span>
        </p>
      ) : null}
    </div>
  );
}
