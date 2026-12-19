import type { Metadata } from "next";
import { OpenFrame } from "@/components/simulation/open-frame";
import { SimulationScreen } from "@/components/simulation/simulation-screen";

export const metadata: Metadata = { title: "Simülasyon", robots: { index: false, follow: false } };

/**
 * /simulation: a typed-in KAP notice through the real system, step by step, nothing recorded. Open to anyone: the
 * landing's header links here, the proxy lets it through without a session (lib/nav.ts OPEN_PATHS) and it sits in its
 * own frame, apart from the signed-in app.
 */
export default function Page() {
  return (
    <OpenFrame>
      <SimulationScreen />
    </OpenFrame>
  );
}
