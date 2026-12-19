import { describe, expect, it } from "vitest";
import type { NodeName } from "@/lib/domain";
import type { SimulationEvent } from "@/lib/domain/simulation";
import { applyEvent, EMPTY_LOG, stageViews, type RunLog } from "../stages";
import { CHAPTER_V, POSITIONS, ROADS, roadPoints, stageAnchor, stampPoint, STAGE_ANCHORS } from "./chart-layout";
import { boatCourse, chartModel, plainReason, travelledRoads } from "./chart-model";

type Status = "done" | "skipped" | "failed" | "waiting";

/** The steps of a run as the server streams them: node, real ms since the start, status. */
function logOf(steps: ReadonlyArray<readonly [NodeName, number, Status?]>, error?: string): RunLog {
  const events: SimulationEvent[] = [
    { type: "accepted", at_ms: 0, run_id: "sim-test", received_at: "2026-12-19T09:00:00.000Z" },
    ...steps.map(([node, at_ms, status = "done"]): SimulationEvent => ({
      type: "step",
      at_ms,
      step: { node, status, latency_ms: null, tokens_in: 0, tokens_out: 0, model_id: null, prompt_version: null, cached: false, parallel_group: null, note_tr: null },
    })),
    ...(error ? [{ type: "error", detail: error } satisfies SimulationEvent] : []),
  ];
  return events.reduce(applyEvent, EMPTY_LOG);
}

const keys = (log: RunLog) => travelledRoads(log).map((r) => `${r.from}>${r.to}`);

/* Three runs recorded from the live system (the order and the real milliseconds of their steps). */
const VETO = logOf([["route", 1], ["pre_gate", 2], ["record", 3]]);
const NO_TRADE = logOf([
  ["route", 7], ["pre_gate", 9], ["guard", 490], ["classifier", 491, "skipped"], ["materiality", 2040], ["reader", 2067],
  ["evidence", 3057], ["merge", 3062], ["skeptic", 4031], ["rule_engine", 5148], ["record", 5148],
]); // prettier-ignore
const QUARANTINE = logOf([["route", 1], ["pre_gate", 2], ["guard", 295], ["compliance", 2572], ["record", 2573]]);

describe("the voyage chart's model", () => {
  it("inks only the roads the notice took: a pre-gate veto leaves by its own exit", () => {
    expect(keys(VETO)).toEqual(["route>pre_gate", "pre_gate>record"]);
    expect(travelledRoads(VETO).find((r) => r.to === "record")?.kind).toBe("exit");
  });

  it("follows the analysts' fan-out into the merge and leaves at the rule engine on a 'no'", () => {
    const roads = keys(NO_TRADE);
    for (const a of ["reader", "materiality", "evidence"]) {
      expect(roads).toContain(`classifier>${a}`);
      expect(roads).toContain(`${a}>merge`);
    }
    expect(roads).toContain("rule_engine>record");
    expect(roads).not.toContain("rule_engine>compliance");
  });

  it("takes the detour from the guard to compliance when the text is quarantined", () => {
    expect(keys(QUARANTINE)).toEqual(["route>pre_gate", "pre_gate>guard", "guard>compliance", "compliance>record"]);
    expect(travelledRoads(QUARANTINE).find((r) => r.from === "guard")?.kind).toBe("detour");
  });

  it("sails the boat one chain from the start to where the run ended, through the middle analyst", () => {
    expect(boatCourse(NO_TRADE, travelledRoads(NO_TRADE))).toEqual(["route", "pre_gate", "guard", "classifier", "materiality", "merge", "skeptic", "rule_engine", "record"]);
    expect(boatCourse(EMPTY_LOG, [])).toEqual([]);
  });

  it("draws the whole course before a run and only what the server sent after it", () => {
    const idle = chartModel(stageViews(EMPTY_LOG), EMPTY_LOG, "idle");
    expect(idle.pins.map((p) => p.node)).not.toContain("filter_action");
    expect(idle.travelled).toEqual([]);
    expect(idle.stamp).toBeNull();
    const running = logOf([["route", 7], ["pre_gate", 9], ["guard", 490], ["materiality", 2040], ["reader", 2067]]);
    const model = chartModel(stageViews(running), running, "running");
    expect(model.pins.find((p) => p.node === "reader")).toMatchObject({ state: "done", atMs: 2067 });
    expect(model.lastAgent).toBe("reader");
  });

  it("stamps a broken run where it broke, with the server's sentence", () => {
    const cut = logOf([["route", 7], ["pre_gate", 9]], "Bağlantı yarıda kesildi.");
    const model = chartModel(stageViews(cut), cut, "failed");
    expect(model.stamp).toMatchObject({ word: "TAMAMLANAMADI", tone: "north", reason: "Bağlantı yarıda kesildi." });
    expect(model.stamp?.at).toBe("pre_gate");
  });

  it("writes a rule's reason as a sentence, without its code", () => {
    expect(plainReason("R03_UNIVERSE: hisse evren dışında — sert veto")).toBe("Hisse evren dışında — sert veto");
    expect(plainReason("Yıllıklandırılmış tutar eşik altında.")).toBe("Yıllıklandırılmış tutar eşik altında.");
    expect(plainReason(undefined)).toBeNull();
  });
});

describe("the voyage chart's layout", () => {
  it("places every node of every road", () => {
    for (const r of ROADS) {
      expect(POSITIONS[r.from], r.from).toBeDefined();
      expect(POSITIONS[r.to], r.to).toBeDefined();
      expect(roadPoints(r).length).toBeGreaterThanOrEqual(3);
    }
  });

  it("sets the chapter marks in one row north of the course, never closer than two units apart", () => {
    const keys = Object.keys(STAGE_ANCHORS) as (keyof typeof STAGE_ANCHORS)[];
    const us = keys.map((k) => stageAnchor(k).u).sort((a, b) => a - b);
    for (let i = 1; i < us.length; i++) expect((us[i] as number) - (us[i - 1] as number)).toBeGreaterThanOrEqual(2);
    for (const k of keys) expect(stageAnchor(k).v).toBe(CHAPTER_V);
    const northmost = Math.min(...Object.values(POSITIONS).map((p) => p.v));
    expect(northmost - CHAPTER_V).toBeGreaterThan(3);
  });

  it("stamps a finished run off the harbour and a broken one under the node it broke on", () => {
    expect(stampPoint("record").u).toBeGreaterThan(20);
    expect(stampPoint("pre_gate").u).toBe(POSITIONS.pre_gate?.u);
  });
});
