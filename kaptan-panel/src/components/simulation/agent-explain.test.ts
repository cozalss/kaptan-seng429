import { describe, expect, it } from "vitest";
import { explainAgent, plainNote } from "./agent-explain";

describe("explainAgent", () => {
  it("says what the step does, why, what happened and that the notice went on", () => {
    const tip = explainAgent("reader", "done", "Metin okundu", false, null);
    expect(tip.what).toMatch(/tutar/);
    expect(tip.why.length).toBeGreaterThan(10);
    expect(tip.happened).toBe("Metin okundu");
    expect(tip.next).toBe("Sonucu bir sonraki adıma aktarıldı.");
  });

  it("says the road ends at the step where the notice stopped, with the reason", () => {
    const tip = explainAgent("rule_engine", "done", null, true, "Kurallar işlem önermedi.");
    expect(tip.next).toBe("Bildirim burada durdu: Kurallar işlem önermedi. Sonraki adımlar çalışmadı.");
    expect(tip.happened).toBe("Adım tamamlandı.");
  });

  it("explains a step that never ran", () => {
    expect(explainAgent("compliance", "notrun", null, false, null).next).toMatch(/çalışmadı/);
  });

  it("turns the system's codes into plain facts", () => {
    expect(plainNote("R03_UNIVERSE: hisse evren dışında — sert veto")).toBe("Bu şirket, KAPtan’ın izlediği şirketler arasında değil.");
    expect(plainNote("Sert veto — LLM çağrısı 0")).toBe("Haber ilk kontrolden geçemedi; hiçbir model çağrılmadı.");
    expect(plainNote("Konu alanı tipledi; LLM gerekmedi")).toBe("Konu alanı tipledi; yapay zekâ gerekmedi");
  });
});
