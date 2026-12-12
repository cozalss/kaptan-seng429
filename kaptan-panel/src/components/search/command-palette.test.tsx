import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApi } from "@/components/solo/money.test-utils";
import CommandPalette from "./command-palette";

const push = vi.fn();
vi.mock("next/navigation", async () => {
  const base = (await import("../nav.test-utils")).mockNavigation();
  return { ...base, useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) };
});

beforeAll(() => {
  // jsdom lacks these; cmdk scrolls the picked row into view and watches sizes.
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe("the Ctrl+K palette", () => {
  it("lists the screens, finds one as you type, and Enter goes there and closes", async () => {
    const u = userEvent.setup({ delay: null });
    const onOpenChange = vi.fn();
    renderWithApi(<CommandPalette open onOpenChange={onOpenChange} />, mockApi({ fresh: false }));
    const box = screen.getByRole("combobox", { name: "Sayfa, şirket ya da duyuru" });
    expect(screen.getByRole("option", { name: /Öneriye düşenler/ })).toBeInTheDocument();
    await u.type(box, "takvim");
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent("Takvim"));
    await u.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/takvim");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("finds a price page under Piyasalar and opens it", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<CommandPalette open onOpenChange={vi.fn()} />, mockApi({ fresh: false }));
    await u.type(screen.getByRole("combobox", { name: "Sayfa, şirket ya da duyuru" }), "bitcoin");
    const option = await screen.findByRole("option", { name: /^Bitcoin.*BTC · Kripto/ });
    expect(screen.getByRole("group", { name: "Piyasalar" })).toContainElement(option);
    await u.click(option);
    expect(push).toHaveBeenCalledWith("/piyasalar/kripto/BTC");
  });

  it("says when prices could not be searched but still shows the rest", async () => {
    const u = userEvent.setup({ delay: null });
    const api = mockApi({ fresh: false });
    renderWithApi(<CommandPalette open onOpenChange={vi.fn()} />, { ...api, marketsSearch: () => Promise.reject(new Error("Fiyatlar yok.")) });
    await u.type(screen.getByRole("combobox", { name: "Sayfa, şirket ya da duyuru" }), "takvim");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 sonuç · Fiyatlarda şu an arayamadım."));
  });
});
