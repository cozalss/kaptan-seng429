import type { Metadata } from "next";
import { SimulationScreen } from "@/components/simulation/simulation-screen";

export const metadata: Metadata = { title: "Simülasyon", robots: { index: false, follow: false } };

/**
 * /simulation: a typed-in KAP notice through the real system, step by step, nothing recorded. Unlisted on purpose:
 * no nav item (lib/nav.ts) and no link points here; open the address directly. The signed-in layout and the proxy's
 * session check apply as on every other screen.
 */
export default function Page() {
  return <SimulationScreen />;
}
