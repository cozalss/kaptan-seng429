import type { Metadata } from "next";
import { MarketDetailScreen } from "@/components/markets/detail/market-detail-screen";
import { parseMarketParams } from "@/components/markets/detail/detail-words";

type Params = Promise<{ segment: string; kod: string }>;

/** The tab's title: the symbol and that it is its price page ("KRGCL fiyatı · KAPtan"). */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { segment, kod } = await params;
  const p = parseMarketParams(segment, kod);
  return { title: p ? `${p.code} fiyatı` : "Piyasalar" };
}

/**
 * /piyasalar/[segment]/[kod]: one instrument's price page (`/piyasalar/bist/KRGCL`, `/piyasalar/kripto/BTC`,
 * `/piyasalar/endeks/XU100`). The address is checked here; a malformed one shows the screen's "not found" state
 * inside the app rather than an error.
 */
export default async function Page({ params }: { params: Params }) {
  const { segment, kod } = await params;
  const p = parseMarketParams(segment, kod);
  return <MarketDetailScreen key={p ? `${p.segment}:${p.code}` : "none"} segment={p?.segment ?? null} code={p?.code ?? null} />;
}
