import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockApi, renderWithApi } from "@/components/solo/money.test-utils";
import { nav } from "../nav.test-utils";
import { SearchBox } from "./search-box";

vi.mock("next/navigation", async () => (await import("../nav.test-utils")).mockNavigation());

beforeAll(() => {
  // jsdom's <dialog> may lack the modal API.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
beforeEach(() => nav.push.mockClear());

describe("the / search", () => {
  it("opens on /, finds a coin's price page beside companies, walks with the arrows and opens with Enter", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithApi(<SearchBox />, mockApi({ fresh: false }));
    fireEvent.keyDown(window, { key: "/" });
    const box = screen.getByRole("searchbox");
    expect(box).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("En az iki harf yaz.");

    await user.type(box, "bitcoin");
    const coin = await screen.findByRole("link", { name: /^Fiyat\s*Bitcoin/ });
    expect(coin).toHaveAttribute("href", "/piyasalar/kripto/BTC");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/\d+ sonuç/));

    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("link")[0]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(box).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(nav.push).toHaveBeenCalledWith(screen.queryAllByRole("link")[0]?.getAttribute("href") ?? "/piyasalar/kripto/BTC");
  });

  it("a row opens by click, and the close button closes", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithApi(<SearchBox />, mockApi({ fresh: false }));
    await user.click(screen.getByRole("button", { name: "Ara: şirket, fiyat ya da duyuru (/)" }));
    await user.type(screen.getByRole("searchbox"), "piyasa");
    await user.click(await screen.findByRole("link", { name: /^Sayfa\s*Piyasalar/ }));
    expect(nav.push).toHaveBeenCalledWith("/piyasalar");
    // Going there closes the box and empties it.
    expect(screen.getByRole("searchbox", { hidden: true })).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Ara: şirket, fiyat ya da duyuru (/)" }));
    await user.type(screen.getByRole("searchbox"), "xq");
    await user.click(screen.getByRole("button", { name: "Kapat (Esc)" }));
    expect(screen.getByRole("searchbox", { hidden: true })).toHaveValue("");
  });
});
