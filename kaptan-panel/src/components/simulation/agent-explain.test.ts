import { describe, expect, it } from "vitest";
import { explainAgent, plainNote } from "./agent-explain";

describe("explainAgent", () => {
  it("says what the step did and why, then where the notice went", () => {
    const tip = explainAgent("route", "done", { did: "Haberi genel yola gönderdi.", why: "Konu belirli bir türe uymuyor." }, null, false, ["Ön eleme"]);
    expect(tip).toEqual({ did: "Haberi genel yola gönderdi.", why: "Konu belirli bir türe uymuyor.", next: "→ Ön eleme" });
  });

  it("joins a fan-out and says when the road ends at this step", () => {
    expect(explainAgent("classifier", "done", null, "Tür tanındı", false, ["Okuyucu", "Önemlilik", "Kanıt"]).next).toBe("→ Okuyucu, Önemlilik ve Kanıt");
    expect(explainAgent("rule_engine", "done", null, null, true).next).toBe("Bildirim burada durdu; sonraki adımlar çalışmadı.");
  });

  it("falls back to the step's own note, made plain, before the result arrives", () => {
    const tip = explainAgent("pre_gate", "done", null, "Sert veto — LLM çağrısı 0", true);
    expect(tip.did).toBe("Haber ilk kontrolden geçemedi; hiçbir model çağrılmadı.");
    expect(tip.why.length).toBeGreaterThan(10);
  });

  it("explains a step that never ran, without a next line", () => {
    expect(explainAgent("compliance", "notrun", null, null, false)).toEqual({ did: "Çalışmadı.", why: "Bildirim daha önce durdu ya da bu yola girmedi.", next: null });
  });

  it("turns the system's codes into plain facts", () => {
    expect(plainNote("R03_UNIVERSE: hisse evren dışında — sert veto")).toBe("Bu şirket, KAPtan’ın izlediği şirketler arasında değil.");
    expect(plainNote("Konu alanı tipledi; LLM gerekmedi")).toBe("Konu alanı tipledi; yapay zekâ gerekmedi");
  });
});
