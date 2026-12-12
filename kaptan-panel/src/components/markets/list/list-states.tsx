"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtTime } from "@/lib/format";
import { href, ROUTES } from "@/lib/nav";
import { ablative } from "@/components/story/turkish";
import { ScreenState } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/primitives";

const SKELETON_ROWS = 12;

/** Before the first answer: the list's own shape as rules (after 280 ms, so a quick answer never flashes). */
export function ListSkeleton() {
  return (
    <div role="status" aria-label="Fiyatlar geliyor…" className="mt-4">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <div key={i} aria-hidden className="mk-skel-row">
          <Skeleton className="size-8 rounded-full" />
          <span className="grid gap-2">
            <Skeleton className="h-3.5 w-[min(60%,16rem)]" />
            <Skeleton className="h-3 w-20" />
          </span>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * Old prices are still prices: the list stays and one quiet line says since when nothing new arrived, with a way to
 * ask again. A retry the person pressed that fails again is said aloud (role="alert").
 */
export function StaleNote({ asOf, failed, onRetry }: { asOf: string | null; failed: boolean; onRetry: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const retry = async () => {
    setBusy(true);
    const ok = await onRetry();
    setBusy(false);
    setLost(!ok);
  };
  const since = asOf ? `Fiyatlar ${ablative(fmtTime(asOf))} beri yenilenmedi.` : "Fiyatlar bir süredir yenilenmedi.";
  return (
    <span className="mk-stale" data-testid="stale-note">
      <span role={lost ? "alert" : undefined}>{failed ? "Fiyatları şu an getiremedim." : since}</span>
      <button type="button" className="mk-retry" onClick={retry} disabled={busy} aria-busy={busy || undefined}>
        {busy ? "Deniyorum…" : "Yeniden dene"}
      </button>
    </span>
  );
}

/** No answer and nothing kept: the designed error place, with the detail folded away. */
export function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <ScreenState kind="error" title="Fiyatları şu an getiremedim." onRetry={onRetry}>
      İnternet bağlantını ya da KAPtan’ın çalıştığını kontrol et; birazdan kendim de yeniden deneyeceğim.
      <details className="mt-3 text-dense">
        <summary className="cursor-pointer font-medium text-ink">Ayrıntı</summary>
        <p className="mt-1">{message}</p>
      </details>
    </ScreenState>
  );
}

/** İzlediklerim with nothing in it: what it is, and the way to fill it. */
export function EmptyWatch() {
  return (
    <ScreenState
      kind="empty"
      title="Henüz bir şey izlemiyorsun."
      action={
        <Button asChild variant="primary">
          <Link href={href.markets("bist")}>BIST listesine bak</Link>
        </Button>
      }
    >
      Bir hissenin, coinin ya da kurun yanındaki ☆ işaretine basınca burada, fiyatıyla birlikte görünür.
    </ScreenState>
  );
}

export type NoMatchKind = "text" | "kap" | "held";

/** A filter that leaves nothing: say which one, and how to undo it. */
export function NoMatch({ kind, text, onClear }: { kind: NoMatchKind; text: string; onClear: () => void }) {
  if (kind === "kap") {
    return (
      <ScreenState kind="empty" title="Bugün KAP’a duyuru veren bir şirket yok." action={<Button onClick={onClear}>Süzgeci kaldır</Button>}>
        Borsa açılınca duyurular burada işaretlenir.
      </ScreenState>
    );
  }
  if (kind === "held") {
    return (
      <ScreenState
        kind="empty"
        title="Bu listede sende olan bir hisse yok."
        action={
          <>
            <Button onClick={onClear}>Süzgeci kaldır</Button>
            <Button asChild variant="link">
              <Link href={ROUTES.portfoy}>Param’a git →</Link>
            </Button>
          </>
        }
      />
    );
  }
  return (
    <ScreenState kind="empty" title={`“${text.trim()}” ile eşleşen bir şey yok.`} action={<Button onClick={onClear}>Aramayı temizle</Button>}>
      Kodu ya da adı yazabilirsin; başını yazmak yeter.
    </ScreenState>
  );
}
