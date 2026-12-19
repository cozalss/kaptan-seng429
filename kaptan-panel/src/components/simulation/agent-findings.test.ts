import { describe, expect, it } from "vitest";
import type { Explain, NodeName } from "@/lib/domain";
import { mockApi } from "@/components/solo/money.test-utils";
import { findingOf, nextNames } from "./agent-findings";

async function proposal(): Promise<Explain> {
  const api = mockApi({ fresh: false });
  const card = (await api.listApprovals("all")).find((c) => c.side === "buy");
  if (!card) throw new Error("no buy suggestion in the test double");
  return api.explain(card.run_id);
}

describe("what each step found in this run", () => {
  it("names the road the router chose and the pre-gate's result", async () => {
    const e = await proposal();
    expect(findingOf("route", e)?.did).toMatch(/yoluna gönderdi\.$/);
    expect(findingOf("route", e)?.why).toMatch(/KAP konusu/);
    expect(findingOf("pre_gate", e)?.did).toBe("Geçirdi.");
  });

  it("says nothing before the result arrives", () => {
    expect(findingOf("route", null)).toBeNull();
  });

  it("gives every step that ran a sentence of its own", async () => {
    const e = await proposal();
    const ran = e.trace.nodes.map((n) => n.node).filter((n) => n !== "approval" && n !== "request_approval" && n !== "execute");
    for (const n of ran) {
      const f = findingOf(n, e);
      expect(f?.did ?? "", n).not.toBe("");
      expect(f?.why ?? "", n).not.toBe("");
    }
  });
});

describe("where the notice went next", () => {
  it("lists the steps a step handed the notice to, by name", () => {
    const ran = new Set<NodeName>(["classifier", "reader", "materiality", "evidence"]);
    expect(nextNames("classifier", ran)).toEqual(expect.arrayContaining(["Okuyucu", "Önemlilik", "Kanıt"]));
    expect(nextNames("classifier", new Set<NodeName>())).toEqual([]);
  });
});
