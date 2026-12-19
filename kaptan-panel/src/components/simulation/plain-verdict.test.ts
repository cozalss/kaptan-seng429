import { describe, expect, it } from "vitest";
import type { Explain } from "@/lib/domain";
import { mockApi } from "@/components/solo/money.test-utils";
import { plainVerdict } from "./plain-verdict";

/** A real run document of the test double: the one behind a buy suggestion. */
async function proposal(): Promise<Explain> {
  const api = mockApi({ fresh: false });
  const card = (await api.listApprovals("all")).find((c) => c.side === "buy");
  if (!card) throw new Error("no buy suggestion in the test double");
  return api.explain(card.run_id);
}

describe("the decision in plain words", () => {
  it("says a suggestion goes to the person, and that nothing is ordered without them", async () => {
    const v = plainVerdict(await proposal());
    expect(v.headline).toBe("KAPtan bu hisseyi almayı önerdi.");
    expect(v.why).toMatch(/hisse için iyi/);
    expect(v.money).toMatch(/sen onaylamadan tek kuruş harcanmaz/);
  });

  it("names the rule that stopped it in everyday words, with what was found and looked for", async () => {
    const e = await proposal();
    const trace = [{ rule: "E3.materiality", passed: false, observed: "%1,1", threshold: "≥ %5 yıllık gelir", detail_tr: "Yıllıklandırılmış tutar eşik altında." }];
    const v = plainVerdict({ ...e, run: { ...e.run, outcome: "NO_TRADE" }, rule_decision: e.rule_decision && { ...e.rule_decision, outcome: "NO_TRADE", trace } });
    expect(v.headline).toBe("KAPtan bu haberle hiçbir şey yapmadı.");
    expect(v.why).toBe("Şirketin aldığı iş, şirketin büyüklüğüne göre çok küçük (bulunan %1,1; en az %5 yıllık gelir olmalıydı).");
    expect(v.money).toBe("Hiçbir şey alınmadı ya da satılmadı. Paran olduğu gibi duruyor.");
  });

  it("says a notice that is not a trading event is just that", async () => {
    const e = await proposal();
    const v = plainVerdict({ ...e, run: { ...e.run, outcome: "NO_TRADE" }, classifier: e.classifier && { ...e.classifier, event_type: "IGNORE" } });
    expect(v.why).toBe("Bu duyuru, hisse fiyatını etkileyecek türden bir haber değil.");
  });

  it("turns the pre-gate's rule code into the fact behind it", async () => {
    const e = await proposal();
    const v = plainVerdict({ ...e, run: { ...e.run, outcome: "PREGATE_VETO" }, pre_gate: { passed: false, reasons: ["R03_UNIVERSE: hisse evren dışında — sert veto"] } });
    expect(v.headline).toBe("KAPtan bu habere hiç bakmadı.");
    expect(v.why).toBe("Bu şirket, KAPtan’ın izlediği şirketler arasında değil.");
  });
});
