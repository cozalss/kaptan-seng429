import type { Metadata } from "next";
import { Suspense } from "react";
import { OpinionsScreen } from "@/components/opinions/opinions-screen";

export const metadata: Metadata = { title: "Kurumlar ne diyor?" };

/**
 * /piyasalar/kurumlar: what brokerage houses said lately about Borsa İstanbul and US shares. A static segment, so it
 * is matched before `/piyasalar/[segment]`. The view rides in the query (`?piyasa=abd&degisim=yukselen&ara=frz`).
 */
export default function Page() {
  return (
    <Suspense>
      <OpinionsScreen />
    </Suspense>
  );
}
