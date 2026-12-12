import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MarketListSegment } from "@/lib/domain/markets";
import { MarketsScreen } from "@/components/markets/list/markets-screen";

export const metadata: Metadata = { title: "Piyasalar" };

/**
 * /piyasalar/[segment]: one tab of Piyasalar (izlediklerim, bist, abd, kripto, doviz). The view (order, filter,
 * heat map) rides in the query (`?sira=yukselen&ara=frz&gorunum=harita`); an unknown tab is a 404.
 */
export default async function Page({ params }: { params: Promise<{ segment: string }> }) {
  const { segment } = await params;
  const parsed = MarketListSegment.safeParse(segment);
  if (!parsed.success) notFound();
  return (
    <Suspense>
      <MarketsScreen segment={parsed.data} />
    </Suspense>
  );
}
