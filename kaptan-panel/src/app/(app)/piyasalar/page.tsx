import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketsScreen } from "@/components/markets/list/markets-screen";

export const metadata: Metadata = { title: "Piyasalar" };

/** /piyasalar: prices of what you watch (or BIST, while you watch nothing), with the six gauges and the tabs. */
export default function Page() {
  return (
    <Suspense>
      <MarketsScreen segment={null} />
    </Suspense>
  );
}
