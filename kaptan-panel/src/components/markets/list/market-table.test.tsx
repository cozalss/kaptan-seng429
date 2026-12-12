import { act, render, screen } from "@testing-library/react";
import { ApiProvider } from "@/lib/api/react";
import type { MarketQuote } from "@/lib/domain/markets";
import { mockApi } from "@/components/solo/money.test-utils";
import { MarketTable } from "./market-table";

vi.mock("next/navigation", async () => (await import("../../nav.test-utils")).mockNavigation());

/** Counts how often a row draws (each row draws its sparkline box once per render). */
const drawn = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/components/markets/shared/market-spark", () => ({
  MarketSpark: () => {
    drawn.n += 1;
    return null;
  },
}));

const ist = (hhmm: string) => new Date(`2027-01-11T${hhmm}:00+03:00`).toISOString();
const quote = (code: string, asOf: string): MarketQuote => ({
  segment: "bist",
  code,
  name: code,
  currency: "TRY",
  price: 10,
  change: 0.1,
  change_pct: 1,
  day_high: null,
  day_low: null,
  volume: null,
  turnover: 1_000_000,
  year_high: null,
  year_low: null,
  market_cap: null,
  as_of: asOf,
  market_state: "open",
  sector: null,
  badges: [],
  kaptan: null,
  watched: false,
});

afterEach(() => vi.useRealTimers());

describe("MarketTable", () => {
  it("the 30-second clock does not re-render the rows; a row keeps its own older time", () => {
    vi.useFakeTimers();
    const items = [quote("AAA", ist("13:25")), quote("BBB", ist("13:24")), quote("CCC", ist("11:02"))];
    render(
      <ApiProvider api={mockApi({ fresh: false })}>
        <MarketTable items={items} sort="ad" label="Liste" sectionAsOf={ist("13:25")} announce={() => {}} />
      </ApiProvider>,
    );
    act(() => vi.advanceTimersByTime(10));
    expect(screen.getByText("11:02")).toBeInTheDocument();
    const settled = drawn.n;
    act(() => vi.advanceTimersByTime(30_000));
    act(() => vi.advanceTimersByTime(30_000));
    expect(drawn.n).toBe(settled);
  });
});
