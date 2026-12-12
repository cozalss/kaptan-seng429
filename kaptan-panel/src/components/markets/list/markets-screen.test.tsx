import { useState, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiProvider } from "@/lib/api/react";
import { ApiError, type KaptanApi } from "@/lib/api/types";
import { createMockApi } from "@/lib/api/mock/mock-api";
import { __setMockDb, MockDb } from "@/lib/api/mock/db";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { SessionProvider } from "@/lib/auth/session-context";
import type { MarketList, MarketListSegment } from "@/lib/domain/markets";
import { __clearMarketMemory, readMarketAnswer } from "@/lib/markets/use-market-feed";
import { __clearSparklines } from "@/lib/markets/use-sparklines";
import { nav } from "../../nav.test-utils";
import { MarketsScreen } from "./markets-screen";

vi.mock("next/navigation", async () => (await import("../../nav.test-utils")).mockNavigation());

beforeEach(() => {
  __clearMarketMemory();
  __clearSparklines();
  nav.search = "";
  nav.push.mockClear();
  window.history.replaceState(null, "", "/piyasalar");
});

type Patch = (api: KaptanApi) => Partial<KaptanApi>;

/** The test double, with some answers replaced. */
function renderWith(ui: ReactNode, patch: Patch = () => ({})) {
  const db = new MockDb(null);
  __setMockDb(db);
  function Frame({ children }: { children: ReactNode }) {
    const [api] = useState(() => {
      const base = createMockApi({ db, latencyMs: 0, live: false });
      return { ...base, ...patch(base) };
    });
    return (
      <SessionProvider user={MOCK_USER}>
        <ApiProvider api={api}>{children}</ApiProvider>
      </SessionProvider>
    );
  }
  return render(<Frame>{ui}</Frame>);
}

/** Lists cut to their first rows (the curated companies, with KAPtan's marks and a measure badge among them). */
const small =
  (n = 24, change: (l: MarketList) => MarketList = (l) => l): Patch =>
  (api) => ({
    marketsList: async (segment: MarketListSegment) => {
      const l = await api.marketsList(segment);
      return change({ ...l, items: l.items.slice(0, n) });
    },
  });

const rowsOf = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>(".mk-row")];

describe("MarketsScreen", () => {
  it("opens İzlediklerim when it holds something: a group per market, the lead line, six gauges, tabs as links", async () => {
    renderWith(<MarketsScreen segment={null} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Borsa İstanbul" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Kripto" })).toBeInTheDocument();
    const h1 = screen.getByRole("heading", { level: 1 });
    await waitFor(() => expect(h1).toHaveTextContent(/Borsa açık; BIST\s100 bugün/));
    expect(screen.getByText(/^İzlediklerin/)).toBeInTheDocument();
    const gauges = await screen.findAllByRole("link", { name: /BIST 100|S&P 500|Nasdaq 100|Bitcoin|Dolar|Gram altın/ });
    expect(gauges.length).toBeGreaterThanOrEqual(6);
    const tabs = screen.getByRole("navigation", { name: "Piyasa türü" });
    expect(within(tabs).getByRole("link", { name: "İzlediklerim" })).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: "Kripto" })).toHaveAttribute("href", "/piyasalar/kripto");
    expect(screen.getAllByRole("table").length).toBeGreaterThanOrEqual(3);
  });

  it("BIST: the order menu names the order and marks its column; the filter narrows and says when nothing is left", async () => {
    const user = userEvent.setup({ delay: null });
    renderWith(<MarketsScreen segment="bist" />, small());
    const table = await screen.findByRole("table", { name: /^BIST hisseleri, en çok işlem görene göre sıralı, 24 satır/ });
    expect(rowsOf(table)).toHaveLength(24);
    expect(within(table).getByRole("columnheader", { name: "İşlem hacmi" })).toHaveAttribute("aria-sort", "descending");
    // Indices stay on top in every order.
    expect(rowsOf(table)[0]).toHaveAttribute("data-code", "XU100");

    const sort = screen.getByLabelText("Sırala");
    await user.selectOptions(sort, "yukselen");
    expect(screen.getByRole("table", { name: /en çok yükselene göre/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Değişim" })).toHaveAttribute("aria-sort", "descending");
    await user.selectOptions(sort, "dusen");
    expect(screen.getByRole("columnheader", { name: "Değişim" })).toHaveAttribute("aria-sort", "ascending");
    await user.selectOptions(sort, "ad");
    expect(screen.getByRole("columnheader", { name: /^Ad/ })).toHaveAttribute("aria-sort", "ascending");
    await waitFor(() => expect(window.location.search).toBe("?sira=ad"), { timeout: 2_000 });

    const filter = screen.getByRole("searchbox", { name: "Bu listede ara" });
    await user.type(filter, "zzzz");
    expect(await screen.findByText("“zzzz” ile eşleşen bir şey yok.")).toBeInTheDocument();
    const clears = screen.getAllByRole("button", { name: "Aramayı temizle" });
    await user.click(clears[clears.length - 1] as HTMLElement);
    expect(filter).toHaveValue("");
    expect(await screen.findByRole("table", { name: /^BIST hisseleri/ })).toBeInTheDocument();

    // Escape clears the words first, then leaves the field.
    await user.type(filter, "x");
    await user.keyboard("{Escape}");
    expect(filter).toHaveValue("");
    expect(filter).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(filter).not.toHaveFocus();
  });

  it("KAPtan's two chips filter BIST, and say how to undo when they leave nothing", async () => {
    const user = userEvent.setup({ delay: null });
    renderWith(<MarketsScreen segment="bist" />, small(24, (l) => ({ ...l, items: l.items.map((q) => (q.kaptan ? { ...q, kaptan: { ...q.kaptan, kap_today: 0, held: false } } : q)) })));
    await screen.findByRole("table", { name: /^BIST hisseleri/ });
    const kap = screen.getByRole("button", { name: "Bugün KAP’a duyuru verenler" });
    await user.click(kap);
    expect(kap).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Bugün KAP’a duyuru veren bir şirket yok.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Süzgeci kaldır" }));
    expect(kap).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Sende olanlar" }));
    expect(await screen.findByText("Bu listede sende olan bir hisse yok.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Param’a git →" })).toHaveAttribute("href", "/portfoy");
  });

  it("a star on a row: pressed at once and said once; a refusal rolls it back", async () => {
    const user = userEvent.setup({ delay: null });
    let refuse = false;
    renderWith(<MarketsScreen segment="abd" />, (api) => ({
      ...small(12)(api),
      marketsWatch: (segment, code) => (refuse ? Promise.reject(new ApiError(409, "conflict", "İzleme listen dolu.")) : api.marketsWatch(segment, code)),
    }));
    const table = await screen.findByRole("table", { name: /^ABD hisseleri/ });
    const free = rowsOf(table).filter((r) => r.querySelector("[aria-pressed='false']"));
    const first = within(free[3] as HTMLElement).getByRole("button", { name: /^İzle: / });
    await user.click(first);
    expect(first).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.getByText("İzleme listene ekledin.")).toBeInTheDocument());

    refuse = true;
    const second = within(free[4] as HTMLElement).getByRole("button", { name: /^İzle: / });
    await user.click(second);
    await waitFor(() => expect(second).toHaveAttribute("aria-pressed", "false"));
  });

  it("mirroring the view to the address keeps its #hash", async () => {
    const user = userEvent.setup({ delay: null });
    window.history.replaceState(null, "", "/piyasalar/bist#liste");
    renderWith(<MarketsScreen segment="bist" />, small());
    await screen.findByRole("table", { name: /^BIST/ });
    await user.selectOptions(screen.getByRole("combobox", { name: /Sırala|Sıra/ }), "ad");
    await waitFor(() => expect(window.location.search).toBe("?sira=ad"), { timeout: 2_000 });
    expect(window.location.hash).toBe("#liste");
  });

  it("a star on a row updates the kept list at once and asks the list again", async () => {
    const user = userEvent.setup({ delay: null });
    const lists = vi.fn();
    renderWith(<MarketsScreen segment="abd" />, (api) => ({
      marketsList: async (segment: MarketListSegment) => {
        lists(segment);
        const l = await api.marketsList(segment);
        return { ...l, items: l.items.slice(0, 12) };
      },
    }));
    const table = await screen.findByRole("table", { name: /^ABD hisseleri/ });
    const row = rowsOf(table).filter((r) => r.querySelector("[aria-pressed='false']"))[2] as HTMLElement;
    const code = row.dataset.code;
    const asked = lists.mock.calls.filter(([s]) => s === "abd").length;
    await user.click(within(row).getByRole("button", { name: /^İzle: / }));
    await waitFor(() => expect((readMarketAnswer("list:abd") as MarketList).items.find((q) => q.code === code)?.watched).toBe(true));
    await waitFor(() => expect(lists.mock.calls.filter(([s]) => s === "abd").length).toBeGreaterThan(asked));
  });

  it("İzlediklerim: an un-starred row leaves at once, and comes back when the server refuses", async () => {
    const user = userEvent.setup({ delay: null });
    let refuse = false;
    let release: (() => void) | null = null;
    renderWith(<MarketsScreen segment="izlediklerim" />, (api) => ({
      marketsUnwatch: async (segment, code) => {
        await new Promise<void>((r) => (release = r));
        if (refuse) throw new ApiError(503, "unavailable", "Olmadı.");
        return api.marketsUnwatch(segment, code);
      },
    }));
    await screen.findByRole("heading", { level: 2, name: "Borsa İstanbul" });
    const rows = () => [...document.querySelectorAll<HTMLElement>(".mk-row")];
    const before = rows().length;
    const first = rows()[0] as HTMLElement;
    const code = first.dataset.code;
    await user.click(within(first).getByRole("button", { name: /^İzle: / }));
    // Gone before the server has answered.
    expect(rows().some((r) => r.dataset.code === code)).toBe(false);
    act(() => release?.());
    await waitFor(() => expect(rows().length).toBe(before - 1));
    expect(rows().some((r) => r.dataset.code === code)).toBe(false);

    refuse = true;
    const next = rows()[0] as HTMLElement;
    const nextCode = next.dataset.code;
    await user.click(within(next).getByRole("button", { name: /^İzle: / }));
    expect(rows().some((r) => r.dataset.code === nextCode)).toBe(false);
    act(() => release?.());
    await waitFor(() => expect(rows().some((r) => r.dataset.code === nextCode)).toBe(true));
  });

  it("keys: j and k walk the rows, i stars the focused one, f goes to the filter, a digit changes the tab", async () => {
    renderWith(<MarketsScreen segment="kripto" />, small(10));
    const table = await screen.findByRole("table", { name: /^Kripto paralar/ });
    const links = rowsOf(table).map((r) => r.querySelector<HTMLElement>(".mk-name"));
    fireEvent.keyDown(window, { key: "j" });
    expect(links[0]).toHaveFocus();
    fireEvent.keyDown(window, { key: "j" });
    expect(links[1]).toHaveFocus();
    fireEvent.keyDown(window, { key: "k" });
    expect(links[0]).toHaveFocus();
    const star = rowsOf(table)[0]?.querySelector("[data-star]");
    const before = star?.getAttribute("aria-pressed");
    fireEvent.keyDown(window, { key: "i" });
    await waitFor(() => expect(star).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true"));
    fireEvent.keyDown(window, { key: "f" });
    expect(screen.getByRole("searchbox", { name: "Bu listede ara" })).toHaveFocus();
    // While typing, letters are letters.
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Bu listede ara" }), { key: "j" });
    expect(screen.getByRole("searchbox", { name: "Bu listede ara" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "3" });
    expect(nav.push).toHaveBeenCalledWith("/piyasalar/abd", { scroll: false });
    fireEvent.keyDown(window, { key: "4" });
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it("the BIST heat map: one tab stop, the arrows walk the tiles, the table opens under it, and back to the list", async () => {
    const user = userEvent.setup({ delay: null });
    nav.search = "gorunum=harita";
    renderWith(<MarketsScreen segment="bist" />, (api) => ({
      ...small()(api),
      marketsHeatmap: async () => {
        const h = await api.marketsHeatmap();
        return { ...h, sectors: h.sectors.slice(0, 3).map((s) => ({ ...s, items: s.items.slice(0, 4) })) };
      },
    }));
    const map = await screen.findByRole("group", { name: /^Şirketler, sektör sektör/ });
    await waitFor(() => expect(map.querySelectorAll(".mkh-tile").length).toBeGreaterThan(4));
    const tiles = [...map.querySelectorAll<HTMLElement>(".mkh-tile")];
    expect(map.querySelectorAll("[tabindex='0']")).toHaveLength(1);
    expect(tiles[0]?.getAttribute("aria-label")).toMatch(/^[A-Z0-9]+, .+, /);
    expect(tiles[0]?.getAttribute("href")).toMatch(/^\/piyasalar\/bist\/[A-Z0-9]+$/);

    tiles[0]?.focus();
    fireEvent.keyDown(map, { key: "ArrowRight" });
    expect(tiles[1]).toHaveFocus();
    fireEvent.keyDown(map, { key: "ArrowDown" });
    expect(tiles[2]).toHaveFocus();
    fireEvent.keyDown(map, { key: "ArrowUp" });
    fireEvent.keyDown(map, { key: "ArrowLeft" });
    expect(tiles[0]).toHaveFocus();
    fireEvent.keyDown(map, { key: "End" });
    expect(tiles[tiles.length - 1]).toHaveFocus();
    fireEvent.keyDown(map, { key: "Home" });
    expect(tiles[0]).toHaveFocus();
    fireEvent.keyDown(map, { key: "x" });
    expect(tiles[0]).toHaveFocus();
    expect(screen.getByText("BIST ısı haritası")).toBeInTheDocument();

    const details = screen.getByText("Isı haritasını tablo olarak gör").closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    const table = await screen.findByRole("table", { name: /BIST şirketleri, sektör sektör/ });
    expect(within(table).getAllByRole("rowgroup").length).toBeGreaterThanOrEqual(4);

    await user.click(screen.getByRole("button", { name: "Liste" }));
    expect(await screen.findByRole("table", { name: /^BIST hisseleri/ })).toBeInTheDocument();
  });

  it("a heat map that does not come says so in place", async () => {
    nav.search = "gorunum=harita";
    renderWith(<MarketsScreen segment="bist" />, (api) => ({ ...small()(api), marketsHeatmap: () => Promise.reject(new ApiError(503, "unavailable", "Isı haritası yok.")) }));
    expect(await screen.findByText("Isı haritası yok.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Fiyatları şu an getiremedim.");
  });

  it("old prices stay with one quiet line; a retry that fails again is said aloud", async () => {
    const user = userEvent.setup({ delay: null });
    let calls = 0;
    renderWith(<MarketsScreen segment="doviz" />, (api) => ({
      marketsList: async (segment: MarketListSegment) => {
        calls += 1;
        if (calls > 1) throw new ApiError(503, "unavailable", "Fiyatları şu an getiremedim.");
        return { ...(await api.marketsList(segment)), stale: true };
      },
    }));
    const note = await screen.findByTestId("stale-note");
    expect(note).toHaveTextContent(/^Fiyatlar \d\d:\d\d’[dt][ae]n beri yenilenmedi\./);
    expect(screen.getByRole("table", { name: /^Döviz ve altın/ })).toBeInTheDocument();
    await user.click(within(note).getByRole("button", { name: "Yeniden dene" }));
    await waitFor(() => expect(within(note).getByRole("alert")).toHaveTextContent("Fiyatları şu an getiremedim."));
  });

  it("nothing at all: the error place with its detail, the gauges keep their names", async () => {
    const user = userEvent.setup({ delay: null });
    const down = () => Promise.reject(new ApiError(503, "unavailable", "Kaynak cevap vermedi."));
    renderWith(<MarketsScreen segment="bist" />, () => ({ marketsList: down, marketsOverview: down }));
    expect(await screen.findByText("Kaynak cevap vermedi.")).toBeInTheDocument();
    const gauges = screen.getByRole("list", { name: "Önemli göstergeler" });
    await waitFor(() => expect(gauges).toHaveTextContent("şu an gelmiyor"));
    expect(gauges).toHaveTextContent("Gram altın");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("hepsi bir arada");
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(screen.getByText("Kaynak cevap vermedi.")).toBeInTheDocument();
  });

  it("watching nothing: the bare address opens BIST; İzlediklerim says how to fill it", async () => {
    const empty: Patch = (api) => ({
      marketsList: async (segment: MarketListSegment) => {
        const l = await api.marketsList(segment);
        return segment === "izlediklerim" ? { ...l, items: [] } : { ...l, items: l.items.slice(0, 8) };
      },
    });
    const first = renderWith(<MarketsScreen segment={null} />, empty);
    expect(await screen.findByRole("table", { name: /^BIST hisseleri/ })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Piyasa türü" })).getByRole("link", { name: "BIST" })).toHaveAttribute("aria-current", "page");
    first.unmount();
    __clearMarketMemory();
    renderWith(<MarketsScreen segment="izlediklerim" />, empty);
    expect(await screen.findByText("Henüz bir şey izlemiyorsun.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "BIST listesine bak" })).toHaveAttribute("href", "/piyasalar/bist");
  });

  it("a closed market's section sits on the recessed tone and its rows say no trade today", async () => {
    renderWith(
      <MarketsScreen segment="bist" />,
      small(6, (l) => ({ ...l, items: l.items.map((q, i) => ({ ...q, market_state: "closed" as const, ...(i === 3 ? { price: null, change: null, change_pct: null } : {}) })) })),
    );
    const table = await screen.findByRole("table", { name: /^BIST hisseleri/ });
    expect(table.closest(".mk-section")).toHaveAttribute("data-tone", "closed");
    expect(within(table).getByText("Bugün işlem görmedi")).toBeInTheDocument();
    expect(screen.getByText("Kapalı")).toBeInTheDocument();
  });
});
