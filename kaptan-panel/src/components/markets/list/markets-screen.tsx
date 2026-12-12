"use client";

import "./list.css";

import { useState } from "react";
import type { MarketList, MarketListSegment, MarketOverview } from "@/lib/domain/markets";
import { OVERVIEW_MS, pollEveryMs } from "@/lib/markets/poll";
import { useMarketFeed } from "@/lib/markets/use-market-feed";
import { currentTimeMs, useNow } from "@/lib/clock";
import { useMarketsOwner } from "@/lib/markets/market-memory";
import { PageHeader } from "@/components/shell/page-frame";
import { HeaderStrip } from "./header-strip";
import { ListBody } from "./list-body";
import { pageSentence, watchLead } from "./list-words";
import { SegmentNav } from "./segment-nav";

/**
 * Piyasalar: the page's sentence (from BIST 100), the six gauges, the tabs and one tab's list. `/piyasalar` opens
 * İzlediklerim when it holds something and BIST when it does not; `/piyasalar/[segment]` opens that tab.
 * One list is fetched at a time, polled at its market's pace.
 */
export function MarketsScreen({ segment }: { segment: MarketListSegment | null }) {
  useMarketsOwner();
  const [landing, setLanding] = useState<MarketListSegment>("izlediklerim");
  const shown = segment ?? landing;
  const overview = useMarketFeed<MarketOverview>("overview", (api) => api.marketsOverview(), () => OVERVIEW_MS);
  const feed = useMarketFeed<MarketList>(
    `list:${shown}`,
    (api) => api.marketsList(shown),
    (d) => pollEveryMs(shown, d ? d.items : [], currentTimeMs()),
  );
  // Nothing watched yet: the bare address opens on BIST instead of an empty tab (decided once, during render).
  if (segment === null && landing === "izlediklerim" && feed.data?.segment === "izlediklerim" && feed.data.items.length === 0) setLanding("bist");

  const now = useNow(60_000);
  const xu100 = overview.data?.items.find((q) => q.code === "XU100");
  const lead = shown === "izlediklerim" && feed.data?.segment === "izlediklerim" ? watchLead(feed.data.items) : null;

  return (
    <div className="mk-screen">
      <PageHeader name="Piyasalar" title={pageSentence(xu100, now)} lead={lead ?? undefined} />
      <HeaderStrip feed={overview} />
      <SegmentNav active={shown} />
      <ListBody key={shown} segment={shown} feed={feed} />
    </div>
  );
}
