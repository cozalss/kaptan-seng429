import type { MarketList, MarketQuote, MarketSegment } from "@/lib/domain/markets";
import { dropMarketAnswer, keepMarketAnswer, keptMarketKeys, readMarketAnswer } from "./use-market-feed";

/**
 * A star changes `watched` in every answer this tab keeps (the lists, the header strip, a detail page), so the next
 * view of any of them paints the star the server just confirmed. İzlediklerim drops an un-starred row; a kept
 * İzlediklerim that lacks a new star is forgotten (it is asked afresh). New objects only. Pure helpers + one writer.
 */
const isRow = (x: MarketQuote, segment: MarketSegment, code: string) => x.segment === segment && x.code === code;

export function withWatched<L extends Pick<MarketList, "items"> & { segment?: string }>(doc: L, segment: MarketSegment, code: string, watched: boolean): L {
  if (doc.segment === "izlediklerim" && !watched) return { ...doc, items: doc.items.filter((x) => !isRow(x, segment, code)) };
  return { ...doc, items: doc.items.map((x) => (isRow(x, segment, code) && x.watched !== watched ? { ...x, watched } : x)) };
}

const hasItems = (x: unknown): x is Pick<MarketList, "items"> & { segment?: string } =>
  typeof x === "object" && x !== null && Array.isArray((x as { items?: unknown }).items);
const isQuote = (x: unknown): x is MarketQuote => typeof x === "object" && x !== null && "watched" in x && "segment" in x && "code" in x;

export function rememberWatched(segment: MarketSegment, code: string, watched: boolean): void {
  for (const key of keptMarketKeys()) {
    const doc = readMarketAnswer(key);
    if (hasItems(doc)) {
      if (doc.segment === "izlediklerim" && watched && !doc.items.some((x) => isRow(x, segment, code))) dropMarketAnswer(key);
      else keepMarketAnswer(key, withWatched(doc, segment, code, watched));
    } else if (isQuote(doc) && isRow(doc, segment, code)) {
      keepMarketAnswer(key, { ...doc, watched });
    }
  }
}
