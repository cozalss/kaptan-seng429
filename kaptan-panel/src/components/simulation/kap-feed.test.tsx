import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { KaptanApi } from "@/lib/api/types";
import type { RecentNotice, SimulationInput } from "@/lib/domain/simulation";
import { mockApi, renderWithApi } from "@/components/solo/money.test-utils";
import { inputOf, kapPage } from "./kap-feed";
import { SimulationScreen } from "./simulation-screen";

const NOTICE: RecentNotice = {
  disclosure_index: 1713111,
  ticker: "YEOTK",
  company_name: "YEO TEKNOLOJİ ENERJİ VE ENDÜSTRİ A.Ş.",
  subject: "Yeni İş İlişkisi",
  route: "E3",
  title: "Yeni İş İlişkisi",
  text: "Şirketimiz ile yurt dışında yerleşik bir müşteri arasında 4.200.000 ABD Doları tutarında tedarik sözleşmesi imzalanmıştır.",
  published_at: "2026-12-17T06:00:44.000Z",
};

function withFeed(base: KaptanApi, notices: RecentNotice[], sent: SimulationInput[] = []): KaptanApi {
  return {
    ...base,
    simulationRecent: async () => ({ notices }),
    simulate: async (input, onEvent) => {
      sent.push(input);
      onEvent({ type: "accepted", at_ms: 0, run_id: "sim-kap", received_at: "2026-12-19T09:00:00.000Z" });
    },
  };
}

describe("Canlı KAP akışı", () => {
  it("brings nothing until asked, then lists the real notices, each a link to its page at KAP", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<SimulationScreen />, withFeed(mockApi({ fresh: false }), [NOTICE]));
    expect(screen.queryByRole("list", { name: "Son KAP bildirimleri" })).not.toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "KAP’tan son bildirimleri getir" }));
    const list = await screen.findByRole("list", { name: "Son KAP bildirimleri" });
    expect(within(list).getByText("YEOTK")).toBeInTheDocument();
    expect(within(list).getByText("Yeni iş / ihale")).toBeInTheDocument();
    const link = within(list).getByRole("link", { name: /KAP’ta aç/ });
    expect(link).toHaveAttribute("href", "https://www.kap.org.tr/tr/Bildirim/1713111");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("sends a chosen notice to the real system as it is and keeps its KAP page beside it", async () => {
    const u = userEvent.setup({ delay: null });
    const sent: SimulationInput[] = [];
    renderWithApi(<SimulationScreen />, withFeed(mockApi({ fresh: false }), [NOTICE], sent));
    await u.click(screen.getByRole("button", { name: "KAP’tan son bildirimleri getir" }));
    await u.click(await screen.findByRole("button", { name: /YEOTK.*Simülasyonda incele/ }));
    expect(sent).toEqual([inputOf(NOTICE)]);
    expect(await screen.findByText("Gerçek KAP bildirimi")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Bu bildirimi KAP’ta aç (yeni sekmede)" })).toHaveAttribute("href", kapPage(1713111));
  });

  it("says so when the last ten days hold no notice a simulation can take", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<SimulationScreen />, withFeed(mockApi({ fresh: false }), []));
    await u.click(screen.getByRole("button", { name: "KAP’tan son bildirimleri getir" }));
    expect(await screen.findByText(/Son 10 günde/)).toBeInTheDocument();
  });

  it("tells plainly that the test double has no KAP feed instead of making notices up", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<SimulationScreen />, mockApi({ fresh: false }));
    await u.click(screen.getByRole("button", { name: "KAP’tan son bildirimleri getir" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("bu test kopyasında KAP akışı yok");
  });
});
