"use client";

import "./markets.css";

import type NumberFlowType from "@number-flow/react";
import { createElement, useSyncExternalStore } from "react";
import { fmtQuotePrice, priceParts } from "@/lib/markets/format";
import { cn } from "@/lib/utils";
import { NoPrice, type QuotePrice } from "./bits";

/** A price that just moved: the tint behind it restarts on every new `n` (a counter, not a timer per row). */
export interface PriceTick {
  n: number;
  dir: "up" | "down";
}

/**
 * A price as text ("312,75 ₺", "10.842,31", "0,00003232 $"). On a new `tick` a faint gain or loss wash behind it
 * fades out in 900 ms (not under reduced motion). Long lists use this; prices are never a live region.
 */
export function PriceText({ quote, tick, detail = false, className }: { quote: QuotePrice; tick?: PriceTick | null; detail?: boolean; className?: string }) {
  if (quote.price === null) {
    return (
      <span className={cn("mk-price", className)}>
        <NoPrice />
      </span>
    );
  }
  return (
    <span className={cn("mk-price", className)}>
      {tick ? <span key={tick.n} aria-hidden data-dir={tick.dir} className="mk-tint" /> : null}
      {fmtQuotePrice(quote, detail)}
    </span>
  );
}

/** NumberFlow needs the Web Animations API (absent in jsdom): plain text there. */
const canFlow = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
let Flow: typeof NumberFlowType | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  if (!loading && canFlow()) {
    loading = import("@number-flow/react").then((m) => {
      Flow = m.default;
      listeners.forEach((l) => l());
    });
  }
  return () => listeners.delete(onChange);
}
const flowReady = () => canFlow() && Flow !== null;

/**
 * A price whose digits roll the way it moved (NumberFlow): only where the count is small (the header strip,
 * İzlediklerim, the detail's big price). Plain text on the server and the first paint, so nothing shifts; the words
 * stay for screen readers; NumberFlow honours reduced motion by itself.
 */
export function PriceFlow({ quote, detail = false, className }: { quote: QuotePrice; detail?: boolean; className?: string }) {
  const ready = useSyncExternalStore(subscribe, flowReady, () => false);
  const parts = priceParts(quote, detail);
  if (!parts) {
    return (
      <span className={cn("mk-price", className)}>
        <NoPrice />
      </span>
    );
  }
  const text = fmtQuotePrice(quote, detail);
  if (!ready || !Flow) return <span className={cn("mk-price", className)}>{text}</span>;
  return (
    <span className={cn("mk-price", className)}>
      <span className="sr-only">{text}</span>
      {createElement(Flow, {
        "aria-hidden": true,
        value: parts.n,
        suffix: parts.suffix,
        locales: "tr-TR",
        format: { minimumFractionDigits: parts.digits, maximumFractionDigits: parts.digits },
        className: "[--number-flow-char-height:1em] [--number-flow-mask-height:0.2em]",
        transformTiming: { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        spinTiming: { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        opacityTiming: { duration: 260, easing: "ease-out" },
      })}
    </span>
  );
}
