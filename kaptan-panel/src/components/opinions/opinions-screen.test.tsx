import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api/types";
import { nav } from "../nav.test-utils";
import { renderWithApi } from "./opinions.test-utils";
import { OpinionsScreen } from "./opinions-screen";

vi.mock("next/navigation", async () => (await import("../nav.test-utils")).mockNavigation());

beforeEach(() => {
  nav.search = "";
  window.history.replaceState(null, "", "/piyasalar/kurumlar");
});

const rowsOf = () => within(screen.getByRole("list", { name: /kurum görüşleri$/ })).getAllByRole("listitem");

describe("OpinionsScreen", () => {
  it("opens on Borsa İstanbul: the sentence, newest first, each row with its source link, the explanation", async () => {
    renderWithApi(<OpinionsScreen />);
    const list = await screen.findByRole("list", { name: "Borsa İstanbul hisseleri için kurum görüşleri" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Son 30 günde Borsa İstanbul hisseleri için \d+ kurum görüşü geldi/);
    expect(screen.getByText(/Kararı sen verirsin; KAPtan burada kendi görüşünü söylemez\./)).toBeInTheDocument();
    const dates = within(list)
      .getAllByRole("listitem")
      .map((li) => li.querySelector("time")?.getAttribute("datetime") ?? "");
    expect(dates).toEqual([...dates].sort().reverse());
    const links = within(list).getAllByRole("link", { name: /^Kaynağı aç/ });
    expect(links.length).toBe(dates.length);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(within(list).getAllByRole("link", { name: "KRGCL" })[0]).toHaveAttribute("href", "/piyasalar/bist/KRGCL");
    // Today's prices arrive from Piyasalar's list: the distance to the target is said in words.
    await waitFor(() => expect(within(list).getAllByText(/^Bugünkü fiyat hedefin %\d+ (altında|üstünde)\.$/).length).toBeGreaterThan(3));
    // An old row is muted and says its age; its distance is not measured.
    const old = within(list).getAllByText(/ay önce verildi; kurum yenilememiş olabilir\.$/);
    expect(old.length).toBeGreaterThan(0);
    expect(old[0]?.closest("li")).toHaveAttribute("data-old");
    const aside = screen.getByRole("complementary", { name: "Nasıl okumalı?" });
    expect(within(aside).getByText("Kurumun yaklaşık bir yıl içinde beklediği fiyat. Tahmindir, söz değildir.")).toBeInTheDocument();
    expect(within(aside).getByText("İş Yatırım, bağlı olduğu İş Bankası için görüş vermiyor.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/analist|getiri potansiyeli|fırsat|hemen/i);
  });

  it("filters by change and by share, says how many it shows, and clears", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithApi(<OpinionsScreen />);
    await screen.findByRole("list", { name: /kurum görüşleri$/ });
    const all = rowsOf().length;
    await user.click(screen.getByRole("button", { name: /^Yükseltilenler/ }));
    expect(screen.getByRole("button", { name: /^Yükseltilenler/ })).toHaveAttribute("aria-pressed", "true");
    expect(rowsOf().every((li) => within(li).queryByText("Yükseltti") !== null)).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent(new RegExp(`^${all} görüşten \\d+’[a-zıiuü]+ gösteriliyor\\.$`));
    await user.click(screen.getByRole("button", { name: /^Düşürülenler/ }));
    expect(rowsOf().every((li) => within(li).queryByText("Düşürdü") !== null)).toBe(true);
    await user.click(screen.getByRole("button", { name: /^Hepsi/ }));
    await user.type(screen.getByLabelText("Hisse süz"), "çelik");
    await waitFor(() => expect(rowsOf().every((li) => within(li).queryByRole("link", { name: "KRGCL" }) !== null)).toBe(true));
    await user.type(screen.getByLabelText("Hisse süz"), "zzz");
    expect(await screen.findByText("Bu süzgece uyan bir görüş yok.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Süzgeci temizle" }));
    await waitFor(() => expect(rowsOf()).toHaveLength(all));
  });

  it("switches to the US and keeps the view in the address", async () => {
    const user = userEvent.setup({ delay: null });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderWithApi(<OpinionsScreen />);
      await screen.findByRole("list", { name: /Borsa İstanbul/ });
      await user.click(screen.getByRole("button", { name: "ABD" }));
      await screen.findByRole("list", { name: "ABD hisseleri için kurum görüşleri" });
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/ABD hisseleri/);
      expect(screen.getByRole("complementary")).not.toHaveTextContent("İş Bankası");
      await user.click(screen.getByRole("button", { name: /^Düşürülenler/ }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(window.location.search).toBe("?piyasa=abd&degisim=dusen");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the view from the address", async () => {
    nav.search = "piyasa=abd&degisim=yukselen";
    renderWithApi(<OpinionsScreen />);
    await screen.findByRole("list", { name: /ABD/ });
    expect(screen.getByRole("button", { name: /^Yükseltilenler/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("an empty start says when the first collection comes", async () => {
    renderWithApi(<OpinionsScreen />, () => ({ opinionsFeed: async () => ({ updated_at: null, items: [] }) }));
    expect(await screen.findByText("İlk toplama bekleniyor.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Borsa İstanbul hisseleri için henüz bir kurum görüşü toplamadım.");
    expect(screen.getByText(/19:30’da toplarım/)).toBeInTheDocument();
  });

  it("a failure says so and retries", async () => {
    const user = userEvent.setup({ delay: null });
    let calls = 0;
    renderWithApi(<OpinionsScreen />, (api) => ({
      opinionsFeed: async (q) => {
        calls += 1;
        if (calls === 1) throw new ApiError(503, "unavailable", "Kurum görüşlerini şu an getiremedim.");
        return api.opinionsFeed(q);
      },
    }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Kurum görüşlerini şu an getiremedim.");
    await user.click(within(alert).getByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findByRole("list", { name: /kurum görüşleri$/ })).toBeInTheDocument();
  });

  it("rows without today's price leave the distance out", async () => {
    renderWithApi(<OpinionsScreen />, () => ({
      marketsList: async () => {
        throw new ApiError(503, "unavailable", "yok");
      },
    }));
    const list = await screen.findByRole("list", { name: /kurum görüşleri$/ });
    expect(within(list).queryByText(/^Bugünkü fiyat hedefin/)).toBeNull();
  });
});
