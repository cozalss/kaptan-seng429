"use client";

import { Button } from "@/components/ui/button";

/**
 * The chart's box when there is no line to draw, at the line's own height (nothing jumps when it arrives): a flat
 * ink baseline while it loads (shown only after 280 ms), the reason in words when the range has too few prices, or
 * the failure with "Yeniden dene".
 */
export function ChartState({
  loading,
  error,
  errorCalm = false,
  onRetry,
  emptyText,
}: {
  loading: boolean;
  error: string | null;
  /** The price source is down for a while (503 provider_unavailable): its own sentence, said politely, not as an alarm. */
  errorCalm?: boolean;
  onRetry?: () => void;
  emptyText: string;
}) {
  if (loading) {
    return (
      <div className="mc-state" data-kind="loading" role="status">
        <span aria-hidden className="mc-state-line" />
        <span className="sr-only">Fiyat çizgisi geliyor…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="mc-state" data-kind="error" role={errorCalm ? "status" : "alert"}>
        <p className="mc-state-text">{errorCalm ? error : "Bu dönemin çizgisini şu an getiremedim."}</p>
        {onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            Yeniden dene
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mc-state" data-kind="empty">
      <span aria-hidden className="mc-state-water" />
      <p className="mc-state-text">{emptyText}</p>
    </div>
  );
}
