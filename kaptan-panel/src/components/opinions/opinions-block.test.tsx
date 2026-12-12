import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api/types";
import { renderWithApi } from "./opinions.test-utils";
import { OpinionsBlock } from "./opinions-block";

vi.mock("next/navigation", async () => (await import("../nav.test-utils")).mockNavigation());

describe("OpinionsBlock", () => {
  it("a covered share: each source's count on its own, the newest three opinions, a link to all of them", async () => {
    renderWithApi(<OpinionsBlock segment="bist" code="KRGCL" />);
    const block = await screen.findByRole("region", { name: "Kurumlar ne diyor?" });
    expect(await within(block).findByText(/^Kaynak: Yahoo Finance, /)).toBeInTheDocument();
    expect(within(block).getByText(/^Kaynak: hedeffiyat\.com\.tr, /)).toBeInTheDocument();
    expect(within(block).getAllByText(/^\d+ kurumdan /)).toHaveLength(2);
    expect(within(block).getAllByText(/^Hedeflerin ortası .+ Bugün .+\.$/)).toHaveLength(2);
    expect(within(block).getAllByRole("listitem")).toHaveLength(3);
    // The share's own page: no share column in its rows.
    expect(within(block).queryByRole("link", { name: "KRGCL" })).toBeNull();
    expect(within(block).getByText("Hedef fiyat: kurumun yaklaşık bir yıl içinde beklediği fiyat. Tahmindir, söz değildir.")).toBeInTheDocument();
    expect(within(block).getByRole("link", { name: "Bu hissenin bütün görüşleri →" })).toHaveAttribute("href", "/piyasalar/kurumlar?ara=KRGCL");
  });

  it("a US share links to the US list; more than three rows says how many", async () => {
    renderWithApi(<OpinionsBlock segment="abd" code="FRZR" />, (api) => ({
      opinionsFor: async (s, c) => {
        const d = await api.opinionsFor(s, c);
        const extra = d.opinions.map((o, i) => ({ ...o, date: `2026-0${i + 1}-15` }));
        return { ...d, opinions: [...d.opinions, ...extra] };
      },
    }));
    const more = await screen.findByRole("link", { name: /^Bu hisse için 4 görüşün hepsini gör/ });
    expect(more).toHaveAttribute("href", "/piyasalar/kurumlar?piyasa=abd&ara=FRZR");
  });

  it("a share nobody covers says so plainly", async () => {
    renderWithApi(<OpinionsBlock segment="bist" code="ORNTX" />);
    expect(await screen.findByText("Bu hisse için elimde bir kurum görüşü yok.")).toBeInTheDocument();
  });

  it("a failure is a quiet line with a retry", async () => {
    const user = userEvent.setup({ delay: null });
    let calls = 0;
    renderWithApi(<OpinionsBlock segment="bist" code="KRGCL" />, (api) => ({
      opinionsFor: async (s, c) => {
        calls += 1;
        if (calls === 1) throw new ApiError(503, "unavailable", "yok");
        return api.opinionsFor(s, c);
      },
    }));
    expect(await screen.findByText(/Kurum görüşlerini şu an getiremedim\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findAllByText(/^\d+ kurumdan /)).toHaveLength(2);
  });

  it("renders nothing for a coin, a currency or an index", () => {
    const { container } = renderWithApi(<OpinionsBlock segment="kripto" code="BTC" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("only a count, no rows and no targets: the sentence alone", async () => {
    renderWithApi(<OpinionsBlock segment="bist" code="MSLHV" />, () => ({
      opinionsFor: async () => ({
        code: "MSLHV",
        name: "MİSAL HAVACILIK A.Ş.",
        price: null,
        currency: "TRY",
        consensus: [{ source: "yahoo", as_of: "2027-01-10", count: 0, positive: 0, neutral: 0, negative: 0, target_low: null, target_mid: null, target_high: null, currency: "TRY" }],
        opinions: [],
      }),
    }));
    expect(await screen.findByText("Bu kaynakta görüş sayısı yok.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
