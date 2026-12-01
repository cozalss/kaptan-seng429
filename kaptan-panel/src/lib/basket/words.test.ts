import { describe, expect, it } from "vitest";
import { changeLine, dayWords, HONEST_NOTE, STATUS_WORD, whenLine } from "./words";

const item = (ticker: string, status: "new" | "kept") => ({ ticker, name: ticker, weight: 0.1, status });

describe("basket words", () => {
  it("names days in plain Turkish", () => {
    expect(dayWords("2026-11-24")).toBe("24 Kasım");
    expect(whenLine({ as_of: "2026-11-24", next_rebalance: "2026-12-31" })).toBe("Liste 24 Kasım kapanışına göre. Sonraki değişim: 31 Aralık kapanışı.");
    expect(whenLine({ as_of: "2026-11-24", next_rebalance: null })).toBe("Liste 24 Kasım kapanışına göre.");
    expect(whenLine({ as_of: null, next_rebalance: "2026-12-31" })).toBeNull();
  });

  it("counts what is new, kept and left against last month", () => {
    const items = [item("AAA", "new"), item("BBB", "kept"), item("CCC", "kept")];
    expect(changeLine({ items, left: [{ ticker: "DDD", name: "DDD" }], previous_as_of: "2026-10-30" })).toBe("Geçen aya göre 1 yeni, 2 aynı kaldı, 1 çıktı.");
    expect(changeLine({ items: [item("BBB", "kept")], left: [], previous_as_of: "2026-10-30" })).toBe("Geçen ayın listesiyle aynı.");
    expect(changeLine({ items, left: [], previous_as_of: null })).toBeNull();
  });

  it("keeps the agreed honest note and the status words", () => {
    expect(HONEST_NOTE).toBe("Kanıtlanmış değil: 2025–26'da BIST100'ü geçti ama şanstan ayrılamıyor. Kaybetmeyi göze alabileceğin parayla.");
    expect(STATUS_WORD).toEqual({ new: "Yeni", kept: "Kaldı", left: "Çıktı" });
  });
});
