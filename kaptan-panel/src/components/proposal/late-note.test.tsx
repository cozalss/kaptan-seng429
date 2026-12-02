import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LateNote } from "./late-note";

describe("LateNote", () => {
  it("names both times in a labelled note and says it was checked at the later price", () => {
    render(<LateNote text="Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)" />);
    const note = screen.getByRole("complementary", { name: "Geç yakalanan öneri" });
    expect(note).toHaveTextContent("Geç yakalandı (bildirim 08:57, KAPtan 12:51'de gördü)");
    expect(note).toHaveTextContent("o anki fiyatla");
    expect(note.textContent).not.toMatch(/TL|₺/);
  });
});
