import { render, screen } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import type { MarketQuote } from "@/lib/domain/markets";
import { mockApi } from "@/components/solo/money.test-utils";
import { ChangePill, KaptanMark, KaptanMarks, MarketRow, MarketSpark, MarketTime, MonogramDisc, PriceFlow, PriceText, TedbirBadges } from "./index";

vi.mock("next/navigation", async () => (await import("../../nav.test-utils")).mockNavigation());

/** Istanbul wall clock → ISO. */
const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();

const quote = (over: Partial<MarketQuote> = {}): MarketQuote => ({
  segment: "bist",
  code: "FRZTS",
  name: "FARAZİ TEKSTİL A.Ş.",
  currency: "TRY",
  price: 312.75,
  change: 3.25,
  change_pct: 1.05,
  day_high: null,
  day_low: null,
  volume: null,
  turnover: 1_250_000_000,
  year_high: null,
  year_low: null,
  market_cap: null,
  as_of: ist("2027-01-11", "13:25"),
  market_state: "open",
  sector: "Tekstil",
  badges: [],
  kaptan: { pending_proposal: false, kap_today: 0, held: false },
  watched: false,
  ...over,
});

const row = (q: MarketQuote, extra: Partial<Parameters<typeof MarketRow>[0]> = {}) =>
  render(
    <ApiProvider api={mockApi({ fresh: false })}>
      <div role="table">
        <MarketRow quote={q} href={`/piyasalar/${q.segment}/${q.code}`} {...extra} />
      </div>
    </ApiProvider>,
  );

describe("a market row", () => {
  it("reads as the name (its link), the code, the price, the change in words and the money traded", () => {
    row(quote());
    const link = screen.getByRole("link", { name: "Farazi Tekstil" });
    expect(link).toHaveAttribute("href", "/piyasalar/bist/FRZTS");
    expect(screen.getByText("FRZTS")).toBeInTheDocument();
    expect(screen.getByText("312,75 ₺")).toBeInTheDocument();
    expect(screen.getByText("+%1,05")).toHaveAttribute("aria-hidden");
    expect(screen.getAllByRole("cell")).toHaveLength(7);
    expect(screen.getByText(/1,3 milyar|1,25 milyar/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "İzle: FRZTS" })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows one measure badge before KAPtan's marks, and the highest mark when there is no measure", () => {
    const { unmount } = row(quote({ badges: [{ kind: "tedbir", label_tr: "Tedbirli" }], kaptan: { pending_proposal: true, kap_today: 2, held: true } }));
    expect(screen.getByText("Tedbirli")).toBeInTheDocument();
    expect(screen.queryByText("Öneri bekliyor")).toBeNull();
    unmount();
    row(quote({ kaptan: { pending_proposal: false, kap_today: 2, held: true } }));
    expect(screen.getByText("KAP: 2 duyuru")).toBeInTheDocument();
  });

  it("says when there was no trade today, and prints its own time when it is older than the section's", () => {
    const { unmount } = row(quote({ price: null, change: null, change_pct: null, turnover: null }));
    expect(screen.getByText("Bugün işlem görmedi")).toBeInTheDocument();
    unmount();
    row(quote({ as_of: ist("2027-01-11", "11:02") }), { timeNote: "11:02" });
    expect(screen.getByText("11:02")).toBeInTheDocument();
  });

  it("re-renders when a badge's kind, the currency or the market's state changes (not only counts)", () => {
    const frame = (q: MarketQuote) => (
      <ApiProvider api={mockApi({ fresh: false })}>
        <div role="table">
          <MarketRow quote={q} href="/piyasalar/bist/FRZTS" />
        </div>
      </ApiProvider>
    );
    const view = render(frame(quote({ badges: [{ kind: "tedbir", label_tr: "Tedbirli" }] })));
    expect(screen.getByText("Tedbirli")).toBeInTheDocument();
    view.rerender(frame(quote({ badges: [{ kind: "brut_takas", label_tr: "Brüt takas" }] })));
    expect(screen.getByText("Brüt takas")).toBeInTheDocument();
    view.rerender(frame(quote({ badges: [{ kind: "brut_takas", label_tr: "Brüt takas" }], currency: "USD" })));
    expect(screen.getByText("312,75 $")).toBeInTheDocument();
    view.rerender(frame(quote({ badges: [{ kind: "brut_takas", label_tr: "Brüt takas" }], currency: "USD", market_state: "closed" })));
    expect(view.container.querySelector(".mk-row")?.getAttribute("data-state")).toBe("closed");
  });

  it("tints a price that just moved and draws the day's line when it has one", () => {
    const { container } = row(quote(), { tick: { n: 3, dir: "up" }, spark: [300, 305, 310] });
    expect(container.querySelector(".mk-tint[data-dir='up']")).not.toBeNull();
    expect(container.querySelector("svg.mk-spark path.mk-spark__line")).not.toBeNull();
  });
});

describe("the small pieces", () => {
  it("discs: an index is a seal, a currency its sign, a coin a double ring", () => {
    const { container } = render(
      <>
        <MonogramDisc segment="endeks" code="XU100" />
        <MonogramDisc segment="doviz" code="USDTRY" />
        <MonogramDisc segment="kripto" code="BTC" />
        <MonogramDisc segment="abd" code="FRZR" />
      </>,
    );
    expect([...container.querySelectorAll(".mk-disc")].map((d) => [d.getAttribute("data-kind"), d.textContent])).toEqual([
      ["endeks", "100"],
      ["sign", "$"],
      ["kripto", "BT"],
      ["plain", "FR"],
    ]);
  });

  it("the change chip: its sign, flat at %0,00, a dash with no number", () => {
    const { container } = render(
      <>
        <ChangePill pct={-0.85} />
        <ChangePill pct={0.001} />
        <ChangePill pct={null} />
      </>,
    );
    expect([...container.querySelectorAll(".mk-chip")].map((c) => c.getAttribute("data-sign"))).toEqual(["down", "flat", "flat"]);
    expect(screen.getByText("−%0,85")).toBeInTheDocument();
  });

  it("KAPtan's marks as a labelled list, nothing when there is none", () => {
    const { container } = render(
      <>
        <KaptanMarks marks={{ pending_proposal: true, kap_today: 1, held: true }} />
        <KaptanMarks marks={{ pending_proposal: false, kap_today: 0, held: false }} />
        <KaptanMark marks={null} />
      </>,
    );
    expect(screen.getByRole("list", { name: "KAPtan’ın işaretleri" })).toHaveTextContent("Öneri bekliyorKAP: 1 duyuruSende");
    expect(container.querySelectorAll("ul")).toHaveLength(1);
  });

  it("measure badges: as many as asked, then a count", () => {
    render(
      <TedbirBadges
        max={1}
        badges={[
          { kind: "tedbir", label_tr: "Tedbirli" },
          { kind: "brut_takas", label_tr: "Brüt takas" },
        ]}
      />,
    );
    expect(screen.getByText("Tedbirli")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(render(<TedbirBadges badges={[]} />).container).toBeEmptyDOMElement();
  });

  it("prices: a dash when there is none, plain text where digits cannot roll", () => {
    render(
      <>
        <PriceText quote={{ segment: "abd", code: "FRZR", currency: "USD", price: null }} />
        <PriceFlow quote={{ segment: "doviz", code: "USDTRY", currency: "TRY", price: 34.6612 }} detail />
        <PriceFlow quote={{ segment: "abd", code: "FRZR", currency: "USD", price: null }} />
      </>,
    );
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(screen.getByText("34,6612 ₺")).toBeInTheDocument();
  });

  it("a sparkline keeps an empty box when there is no line", () => {
    const { container } = render(
      <>
        <MarketSpark values={undefined} waterline={1} />
        <MarketSpark values={[1, 2]} waterline={1.5} last={3} />
      </>,
    );
    expect(container.querySelectorAll("span.mk-spark")).toHaveLength(1);
    expect(container.querySelectorAll("svg.mk-spark clipPath")).toHaveLength(2);
  });

  it("the market's time: the full line, and the gauge's short one that still reads the state", async () => {
    const asOf = new Date(Date.now() - 3 * 86_400_000).toISOString();
    render(
      <>
        <MarketTime phase="closed" asOf={asOf} prefix="BIST" />
        <MarketTime phase="open" asOf={new Date().toISOString()} live compact />
      </>,
    );
    expect(await screen.findByText(/^BIST · /)).toHaveTextContent(/Kapalı/);
    const live = document.querySelector(".mk-lamp[data-live='true']");
    expect(live).not.toBeNull();
    expect(screen.getByText("Açık")).toHaveClass("sr-only");
  });
});
