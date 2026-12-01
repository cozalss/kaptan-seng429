import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MonthBasket as MonthBasketSchema, type MonthBasket as Basket } from "@/lib/domain/basket";
import { mockApi, renderWithApi } from "@/components/solo/money.test-utils";
import { HONEST_NOTE } from "@/lib/basket/words";
import { MonthBasket } from "./month-basket";

vi.mock("next/navigation", async () => (await import("../nav.test-utils")).mockNavigation());

const EMPTY: Basket = {
  strategy: "MLV-N10-L200",
  as_of: null,
  signal_day: null,
  next_rebalance: "2026-12-31",
  previous_as_of: null,
  items: [],
  left: [],
  pool_n: 0,
  data_note_tr: "Bu ayın listesi çıkarılamadı: son 12 ayın günlük fiyatları yeterli değil.",
};

describe("Bu ayın 10 hissesi", () => {
  it("lists ten names with equal shares, new or kept, the ones that left and the honest note", async () => {
    const api = mockApi({ fresh: false });
    MonthBasketSchema.parse(await api.monthBasket());
    renderWithApi(<MonthBasket />, api);
    const block = await screen.findByRole("region", { name: "Bu ayın 10 hissesi" });
    const list = await within(block).findByRole("list", { name: "Bu ayın hisseleri" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(10);
    expect(within(rows[0] as HTMLElement).getByText("%10")).toBeInTheDocument();
    expect(within(list).getAllByText("Yeni")).toHaveLength(3);
    expect(within(list).getAllByText("Kaldı")).toHaveLength(7);
    expect(within(rows[0] as HTMLElement).getByRole("link")).toHaveAttribute("href", "/hisse/DMOOT");
    const left = within(block).getByRole("list", { name: "Geçen aydan çıkanlar" });
    expect(within(left).getAllByText("Çıktı")).toHaveLength(3);
    expect(within(block).getByText(/Geçen aya göre 3 yeni, 7 aynı kaldı, 3 çıktı\./)).toBeInTheDocument();
    expect(within(block).getByTestId("sepet-notu")).toHaveTextContent(HONEST_NOTE);
    expect(block.textContent).not.toMatch(/₺|TL/);
  });

  it("says plainly why there is no list, and still shows the note", async () => {
    const base = mockApi({ fresh: false });
    renderWithApi(<MonthBasket />, { ...base, monthBasket: () => Promise.resolve(EMPTY) });
    const block = await screen.findByRole("region", { name: "Bu ayın 10 hissesi" });
    expect(await within(block).findByText(/çıkarılamadı/)).toBeInTheDocument();
    expect(within(block).queryByRole("list")).toBeNull();
    expect(within(block).getByTestId("sepet-notu")).toBeInTheDocument();
  });

  it("shows an error with a retry when the list cannot be read", async () => {
    const base = mockApi({ fresh: false });
    renderWithApi(<MonthBasket />, { ...base, monthBasket: () => Promise.reject(new Error("down")) });
    const block = await screen.findByRole("region", { name: "Bu ayın 10 hissesi" });
    expect(await within(block).findByRole("alert")).toBeInTheDocument();
    expect(within(block).getByRole("button", { name: "Yeniden dene" })).toBeInTheDocument();
  });
});
