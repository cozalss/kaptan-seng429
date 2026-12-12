"use client";

import "./markets.css";

import { useState } from "react";
import type { MarketSegment, MarketWatchList } from "@/lib/domain/markets";
import { useApi } from "@/lib/api/react";
import { errorMessage } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export interface MarketStarProps {
  segment: MarketSegment;
  code: string;
  /** What the server said last. */
  watched: boolean;
  /** Called with the server's answer once it has arrived (not on the optimistic flip). */
  onChange?: (watched: boolean, list: MarketWatchList) => void;
  /** Called on the optimistic flip; may return the undo, run when the server refuses. */
  onToggle?: (want: boolean) => (() => void) | undefined;
  /** "icon": a 44px star for a row (out of the tab order: rows use the `i` key); "full": the detail page's button. */
  variant?: "icon" | "full";
  /**
   * The icon star has no status region of its own (a list would hold hundreds): the list passes its one polite
   * announcer here. The full button announces by itself.
   */
  announce?: (sentence: string) => void;
  className?: string;
}

const SAID_ON = "İzleme listene ekledin.";
const SAID_OFF = "İzlemeyi bıraktın.";

/**
 * Star or un-star any instrument (İzlediklerim). The star flips at once; the server's answer (the whole list) then
 * decides, and a failure puts the star back and says why in a toast. A BIST share is the same star as on its company
 * page. The outcome is announced politely ("İzleme listene ekledin.").
 */
export function MarketStar({ segment, code, watched, onChange, onToggle, variant = "icon", announce, className }: MarketStarProps) {
  const api = useApi();
  const [shown, setShown] = useState(watched);
  const [seen, setSeen] = useState(watched);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // The server's word wins whenever it changes (a poll, another page's star).
  if (watched !== seen) {
    setSeen(watched);
    setShown(watched);
  }

  const toggle = async () => {
    if (busy) return;
    const want = !shown;
    setShown(want);
    setBusy(true);
    const undo = onToggle?.(want);
    try {
      const list = await (want ? api.marketsWatch(segment, code) : api.marketsUnwatch(segment, code));
      const now = list.items.some((w) => w.segment === segment && w.code === code);
      setShown(now);
      setSaid(now ? SAID_ON : SAID_OFF);
      announce?.(now ? SAID_ON : SAID_OFF);
      onChange?.(now, list);
    } catch (e) {
      setShown(!want);
      undo?.();
      notify.error(want ? `${code} izleme listene eklenemedi` : `${code} izleme listenden çıkarılamadı`, errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (variant === "full") {
    return (
      <>
        <Button variant={shown ? "secondary" : "primary"} onClick={toggle} aria-pressed={shown} aria-busy={busy || undefined} className={className}>
          <Icon name="star" size={18} className={shown ? "fill-current" : undefined} />
          {shown ? "İzliyorsun" : "İzlemeye al"}
        </Button>
        <span role="status" className="sr-only">
          {said}
        </span>
      </>
    );
  }
  return (
    <button type="button" tabIndex={-1} onClick={toggle} aria-pressed={shown} aria-busy={busy || undefined} aria-label={`İzle: ${code}`} title={shown ? "İzlemeyi bırak (i)" : "İzlemeye al (i)"} data-star="" className={cn("mk-star", className)}>
      <Icon name="star" size={20} />
    </button>
  );
}
