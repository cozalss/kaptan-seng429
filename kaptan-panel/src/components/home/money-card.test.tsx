import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Overview } from "@/lib/solo/overview";
import { MoneyCard } from "./money-card";

const cashOnly = {
  equity_now: 1300,
  capital_start: 1300,
  cash: 1300,
  pnl_abs: 0,
  allocations: [],
  equity_series: [],
  prices_as_of: null,
} as unknown as Overview;

describe("Cüzdanım", () => {
  it("shows the total, cash and shares, and links to the money forms", () => {
    render(<MoneyCard overview={cashOnly} todayPct={null} />);
    const card = screen.getByRole("region", { name: "Cüzdanım" });
    expect(within(card).getByText("Nakit: %100")).toBeInTheDocument();
    expect(within(card).getByText("1.300,00 ₺")).toBeInTheDocument();
    expect(within(card).getByText("0,00 ₺")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Para Ekle" })).toHaveAttribute("href", "/portfoy#para-ekle");
    expect(within(card).getByRole("link", { name: "İşlem Geçmişi" })).toHaveAttribute("href", "/portfoy#hareketler");
  });

  it("the eye hides every amount and brings it back", () => {
    render(<MoneyCard overview={cashOnly} todayPct={null} />);
    const eye = screen.getByRole("button", { name: "Tutarları gizle" });
    fireEvent.click(eye);
    expect(eye).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/1\.300/)).toBeNull();
    fireEvent.click(eye);
    expect(screen.getByText("1.300,00 ₺")).toBeInTheDocument();
  });
});
