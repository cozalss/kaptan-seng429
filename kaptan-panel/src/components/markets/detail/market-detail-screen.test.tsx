import { useState, type ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiProvider } from "@/lib/api/react";
import { ApiError, type KaptanApi } from "@/lib/api/types";
import { createMockApi } from "@/lib/api/mock/mock-api";
import { __setMockDb, MockDb } from "@/lib/api/mock/db";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { SessionProvider } from "@/lib/auth/session-context";
import { __clearMarketMemory } from "@/lib/markets/use-market-feed";
import { DeskStateProvider } from "@/components/shell/desk-state";
import { renderWithDesk } from "@/components/harness.test-utils";
import { MarketDetailScreen } from "./market-detail-screen";

vi.mock("next/navigation", async () => (await import("../../nav.test-utils")).mockNavigation());

beforeEach(() => __clearMarketMemory());

/** The test double, with some answers replaced (a failing quote, a failing chart). */
function renderWith(ui: ReactNode, patch: (api: KaptanApi) => Partial<KaptanApi>) {
  const db = new MockDb(null);
  __setMockDb(db);
  function Frame({ children }: { children: ReactNode }) {
    const [api] = useState(() => {
      const base = createMockApi({ db, latencyMs: 0, live: false });
      return { ...base, ...patch(base) };
    });
    return (
      <SessionProvider user={MOCK_USER}>
        <ApiProvider api={api}>
          <DeskStateProvider>{children}</DeskStateProvider>
        </ApiProvider>
      </SessionProvider>
    );
  }
  return render(<Frame>{ui}</Frame>);
}

describe("MarketDetailScreen", () => {
  it("opens a BIST share price first, with KAPtan's reading and the way to its company page", async () => {
    renderWithDesk(<MarketDetailScreen segment="bist" code="KRGCL" />);
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent(/KRGCL · Borsa İstanbul\.\s*Koru Çelik bugün %[\d,]+ (yukarıda|aşağıda)\./);
    expect(screen.getByRole("navigation", { name: "Konum" })).toHaveTextContent("Piyasalar›BIST›KRGCL".replace(/›/g, ""));
    expect(screen.getByRole("link", { name: "BIST" })).toHaveAttribute("href", "/piyasalar/bist");
    expect(screen.getByRole("heading", { level: 2, name: "KAPtan bu şirkette ne gördü?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Şirket sayfası →" })).toHaveAttribute("href", "/hisse/KRGCL");
    expect(await screen.findByRole("heading", { level: 3, name: "Son KAP duyuruları" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Dönem" })).toBeInTheDocument();
    expect(await screen.findByRole("slider", { name: "Fiyat çizgisi, 1 gün" })).toBeInTheDocument();
    const stats = screen.getByRole("region", { name: "Rakamlar" });
    expect(within(stats).getByText("Bugünün aralığı")).toBeInTheDocument();
    expect(within(stats).getByText("Şirketin borsadaki değeri")).toBeInTheDocument();
  });

  it("switches the range and keeps the pressed button in focus", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithDesk(<MarketDetailScreen segment="bist" code="KRGCL" />);
    await screen.findByRole("slider", { name: "Fiyat çizgisi, 1 gün" });
    const week = screen.getByRole("button", { name: "1H, 1 hafta" });
    await user.click(week);
    expect(await screen.findByRole("slider", { name: "Fiyat çizgisi, 1 hafta" })).toBeInTheDocument();
    expect(week).toHaveAttribute("aria-pressed", "true");
    expect(week).toHaveFocus();
    expect(screen.getByText(/^Son 1 haftada$/)).toBeInTheDocument();
  });

  it("gives a US share a plain Hakkında, and no KAPtan block", async () => {
    renderWithDesk(<MarketDetailScreen segment="abd" code="FRZR" />);
    expect(await screen.findByRole("heading", { level: 2, name: "Hakkında" })).toBeInTheDocument();
    expect(screen.getByText("ABD borsasında işlem gören bir şirket; fiyatını dolarla yazıyorum.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "KAPtan bu şirkette ne gördü?" })).toBeNull();
    expect(screen.getByRole("link", { name: "ABD" })).toHaveAttribute("href", "/piyasalar/abd");
  });

  it("says gram gold is worked out, and files an index under its market", async () => {
    renderWithDesk(<MarketDetailScreen segment="doviz" code="ALTIN" />);
    expect(await screen.findByText("Ons fiyatı ve dolar kurundan hesaplandı.")).toBeInTheDocument();
    expect(screen.getByText("yaklaşık")).toBeInTheDocument();
  });

  it("files an index under its shares' tab", async () => {
    renderWithDesk(<MarketDetailScreen segment="endeks" code="XU100" />);
    expect(await screen.findByRole("link", { name: "BIST" })).toHaveAttribute("href", "/piyasalar/bist");
    expect(screen.getByText("KAPtan duyuruları şirket şirket okur; bir endeks için öneri çıkarmaz.")).toBeInTheDocument();
  });

  it("stars and un-stars the instrument", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithDesk(<MarketDetailScreen segment="kripto" code="FRZK" />);
    const star = await screen.findByRole("button", { name: /İzlemeye al|İzliyorsun/ });
    const before = star.getAttribute("aria-pressed");
    await user.click(star);
    expect(await screen.findByRole("status")).toHaveTextContent(before === "true" ? "İzlemeyi bıraktın." : "İzleme listene ekledin.");
  });

  it("says plainly when there is no such symbol, with a way back", async () => {
    renderWithDesk(<MarketDetailScreen segment="bist" code="YOKBU" />);
    expect(await screen.findByText("Bu sembolü bulamadım.")).toBeInTheDocument();
    expect(screen.getByText(/“YOKBU” diye bir hisse, coin ya da kur bilmiyorum/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Piyasalar’a dön" })).toHaveAttribute("href", "/piyasalar");
  });

  it("shows the not-found place for a malformed address without asking the API", () => {
    renderWithDesk(<MarketDetailScreen segment={null} code={null} />);
    expect(screen.getByText("Bu sembolü bulamadım.")).toBeInTheDocument();
  });

  it("waits with the boat while the price comes", () => {
    renderWithDesk(<MarketDetailScreen segment="bist" code="KRGCL" />);
    expect(screen.getByRole("status")).toHaveTextContent("KRGCL fiyatını getiriyorum…");
  });

  it("offers a retry when the price cannot be loaded", async () => {
    let fail = true;
    renderWith(<MarketDetailScreen segment="abd" code="FRZR" />, (api) => ({
      marketsQuote: (s, c) => (fail ? Promise.reject(new ApiError(503, "unavailable", "Fiyatları şu an getiremedim.")) : api.marketsQuote(s, c)),
    }));
    expect(await screen.findByText("Fiyatı şu an getiremedim.")).toBeInTheDocument();
    fail = false;
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Hakkında" })).toBeInTheDocument();
  });

  it("keeps the page when a range's line fails, and says so in the chart", async () => {
    renderWith(<MarketDetailScreen segment="abd" code="FRZR" />, () => ({
      marketsChart: () => Promise.reject(new ApiError(503, "unavailable", "Çizgi gelmedi.")),
    }));
    expect(await screen.findByText("Bu dönemin çizgisini şu an getiremedim.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Hakkında" })).toBeInTheDocument();
  });

  it("draws nothing for a share that has no price, and says why", async () => {
    renderWithDesk(<MarketDetailScreen segment="bist" code="TMSMG" />);
    expect(await screen.findByText(/için şu an bir fiyat yok\.$/)).toBeInTheDocument();
    expect(await screen.findByText("Kayıtlı bir fiyat olmadığı için çizecek bir şey yok.")).toBeInTheDocument();
    expect(screen.getAllByText("Kayıtlı değil").length).toBeGreaterThan(0);
    // KAPtan keeps no record of this share: one plain sentence, no failure and no link to a company page that is not there.
    expect(await screen.findByText("KAPtan’ın bu şirket için bir kaydı yok; burada yalnızca fiyatını görüyorsun.")).toBeInTheDocument();
    expect(screen.queryByText(/getiremedim/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Şirket sayfası →" })).not.toBeInTheDocument();
  });

  it("offers a retry when KAPtan's records for the share fail to come", async () => {
    let fail = true;
    renderWith(<MarketDetailScreen segment="bist" code="KRGCL" />, (api) => ({
      company: (t, p) => (fail ? Promise.reject(new ApiError(503, "unavailable", "Gelmedi.")) : api.company(t, p)),
    }));
    expect(await screen.findByText(/Bu şirketin KAPtan kayıtlarını şu an getiremedim\./)).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findByRole("heading", { level: 3, name: "Son KAP duyuruları" })).toBeInTheDocument();
  });

  it("a price source that is down is a calm, retryable place, never 'Bu sembolü bulamadım'", async () => {
    let down = true;
    const user = userEvent.setup({ delay: null });
    renderWith(<MarketDetailScreen segment="abd" code="FRZR" />, (api) => ({
      marketsQuote: (segment, code) =>
        down ? Promise.reject(new ApiError(503, "provider_unavailable", "Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene.")) : api.marketsQuote(segment, code),
    }));
    expect(await screen.findByText("Fiyat kaynağına şu an ulaşamıyorum.")).toBeInTheDocument();
    expect(screen.queryByText("Bu sembolü bulamadım.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    down = false;
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Hakkında" })).toBeInTheDocument();
  });

  it("a range's line whose source is down says so calmly in the chart, with a retry", async () => {
    renderWith(<MarketDetailScreen segment="abd" code="FRZR" />, () => ({
      marketsChart: () => Promise.reject(new ApiError(503, "provider_unavailable", "Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene.")),
    }));
    expect(await screen.findByText("Fiyat kaynağına şu an ulaşamıyorum; biraz sonra yeniden dene.")).toBeInTheDocument();
    expect(screen.queryByText("Bu dönemin çizgisini şu an getiremedim.")).toBeNull();
    expect(screen.getByRole("button", { name: "Yeniden dene" })).toBeInTheDocument();
  });
});
