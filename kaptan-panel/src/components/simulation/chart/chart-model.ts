import { NODE_LABELS, type NodeName } from "@/lib/domain";
import type { SimulationStep } from "@/lib/domain/simulation";
import { GHOSTS, notUnderstood, outcomeWords, STAGES, type RunLog, type StageKey, type StageStatus, type StageView } from "../stages";
import { plainVerdict } from "../plain-verdict";
import { ANALYSTS, CHART_NODES, roadsInto, type Road } from "./chart-layout";

/**
 * What the sea chart shows, read only from what the server sent (the same rule as the timeline): a node lights when
 * its step arrives, a road is inked when the node at its end arrives from the node at its start, and the boat sails
 * to the last node that arrived. Nothing here guesses what is running now.
 */
export type RunPhase = "idle" | "running" | "done" | "failed";

/**
 * `ahead`: not reached yet; `awaited`: its stage is the one in progress; `passed`: the server ran past it without
 * work (a step "skipped", e.g. the subject already typed the notice); `stopped`: the run ended on its "no";
 * `unreached`: the run ended before it.
 */
export type PinState = "idle" | "ahead" | "awaited" | "done" | "passed" | "failed" | "waiting" | "stopped" | "unreached";

export interface ChartPin {
  node: NodeName;
  kind: "llm" | "code" | "human";
  label: string;
  state: PinState;
  /** Real ms since the server started the run, when the node reported; null before. */
  atMs: number | null;
  step: SimulationStep | null;
}

export interface ChartRoad extends Road {
  /** Order in which it was inked (0 first). */
  order: number;
}

export type StampTone = "gain" | "loss" | "neutral" | "north";

export interface ChartStamp {
  /** The word on the stamp, in capitals: AL, SAT, İŞLEM YOK… */
  word: string;
  tone: StampTone;
  /** The first reason, in the page's own words. */
  reason: string | null;
  /** Where it is stamped: the harbour, or the node the run broke on. */
  at: NodeName;
}

export interface ChartStage {
  key: StageKey;
  title: string;
  status: StageStatus;
  atMs: number | null;
}

export interface ChartModel {
  phase: RunPhase;
  pins: ChartPin[];
  /** The roads the notice took, in the order they were inked. */
  travelled: ChartRoad[];
  /** The boat's course: the chain of nodes from the start to where it is now. */
  course: NodeName[];
  stamp: ChartStamp | null;
  stages: ChartStage[];
  /** The agent that reported last, for the crew card; null when no agent has (yet). */
  lastAgent: NodeName | null;
}

/** A reason as a sentence on the stamp: the rule's code ("R03_UNIVERSE: …") is for the record, not for the chart. */
export function plainReason(reason: string | undefined): string | null {
  const text = reason?.replace(/^[A-Z][A-Z0-9_]*:\s*/, "").trim();
  return text ? text.charAt(0).toLocaleUpperCase("tr-TR") + text.slice(1) : null;
}

const STAMP_WORDS: Readonly<Record<string, string>> = {
  PROPOSE: "AL",
  NO_TRADE: "İŞLEM YOK",
  HOLD: "BEKLEMEDE",
  PREGATE_VETO: "ÖN ELEMEDE DURDU",
  QUARANTINED: "KARANTİNA",
};

/** The first time each node reported, in arrival order. */
function arrivals(log: RunLog): Map<NodeName, { index: number; atMs: number; step: SimulationStep }> {
  const seen = new Map<NodeName, { index: number; atMs: number; step: SimulationStep }>();
  log.steps.forEach(({ step, atMs }, index) => {
    if (!seen.has(step.node)) seen.set(step.node, { index, atMs, step });
  });
  return seen;
}

/**
 * The roads the notice took. A node came from the node that arrived last before it among those with a road into it;
 * the merge came from every analyst that arrived (they ran at the same time).
 */
export function travelledRoads(log: RunLog): ChartRoad[] {
  const seen = arrivals(log);
  const ordered = [...seen.entries()].sort((a, b) => a[1].index - b[1].index);
  const out: ChartRoad[] = [];
  for (const [node, arrived] of ordered) {
    const into = roadsInto(node).filter((r) => {
      const from = seen.get(r.from);
      return from !== undefined && from.index < arrived.index;
    });
    if (!into.length) continue;
    const picked = node === "merge" ? into.filter((r) => ANALYSTS.includes(r.from)) : [into.reduce((best, r) => ((seen.get(r.from)?.index ?? -1) > (seen.get(best.from)?.index ?? -1) ? r : best))];
    for (const r of picked) out.push({ ...r, order: out.length });
  }
  return out;
}

/** The boat's course: back from the last node that arrived, one road at a time (through the middle analyst). */
export function boatCourse(log: RunLog, travelled: readonly ChartRoad[]): NodeName[] {
  const seen = arrivals(log);
  if (!seen.size) return [];
  const last = [...seen.entries()].reduce((a, b) => (b[1].index > a[1].index ? b : a))[0];
  const chain: NodeName[] = [last];
  for (let guard = 0; guard < CHART_NODES.length; guard++) {
    const head = chain[0] as NodeName;
    const into = travelled.filter((r) => r.to === head);
    if (!into.length) break;
    const via = into.find((r) => r.from === "materiality") ?? into[0];
    chain.unshift((via as ChartRoad).from);
  }
  return chain;
}

function stageOf(node: NodeName): StageKey | null {
  return STAGES.find((s) => s.nodes.includes(node))?.key ?? null;
}

function pinState(node: NodeName, step: SimulationStep | null, stage: StageView | undefined, phase: RunPhase, stoppedHere: boolean): PinState {
  if (step) {
    if (step.status === "failed") return "failed";
    if (step.status === "waiting") return "waiting";
    if (step.status === "skipped") return "passed";
    return stoppedHere ? "stopped" : "done";
  }
  if (phase === "idle") return "idle";
  if (phase === "running") return stage?.status === "active" ? "awaited" : "ahead";
  return "unreached";
}

/** The node a stopped or failed stage ended on: the last of its nodes that reported. */
function breakNode(stages: readonly StageView[], seen: ReturnType<typeof arrivals>): NodeName | null {
  const broken = stages.find((s) => s.status === "stopped" || s.status === "failed");
  if (!broken) return null;
  const own = broken.nodes.filter((n) => seen.has(n));
  if (!own.length) return null;
  return own.reduce((a, b) => ((seen.get(b)?.index ?? -1) > (seen.get(a)?.index ?? -1) ? b : a));
}

export function chartModel(stages: readonly StageView[], log: RunLog, phase: RunPhase): ChartModel {
  const seen = arrivals(log);
  const stopAt = breakNode(stages, seen);
  const byKey = new Map(stages.map((s) => [s.key, s]));
  const pins = CHART_NODES.filter((n) => GHOSTS.has(n) || seen.has(n)).map((node): ChartPin => {
    const got = seen.get(node);
    const key = stageOf(node);
    return {
      node,
      kind: NODE_LABELS[node].kind,
      label: NODE_LABELS[node].tr,
      state: pinState(node, got?.step ?? null, key ? byKey.get(key) : undefined, phase, node === stopAt),
      atMs: got?.atMs ?? null,
      step: got?.step ?? null,
    };
  });
  const travelled = travelledRoads(log);
  const agents = [...seen.entries()].filter(([n, a]) => NODE_LABELS[n].kind === "llm" && a.step.status !== "skipped");
  const lastAgent = agents.length ? agents.reduce((a, b) => (b[1].index > a[1].index ? b : a))[0] : null;
  return {
    phase,
    pins,
    travelled,
    course: boatCourse(log, travelled),
    stamp: stampOf(log, stopAt),
    stages: stages.map((s) => ({ key: s.key, title: s.title, status: s.status, atMs: s.atMs })),
    lastAgent,
  };
}

function stampOf(log: RunLog, stopAt: NodeName | null): ChartStamp | null {
  const e = log.explain;
  if (e) {
    const words = outcomeWords(e);
    const lost = notUnderstood(e) !== null;
    const sell = e.run.outcome === "PROPOSE" && e.approval?.side === "sell";
    const word = lost ? "ANLAŞILMADI" : sell ? "SAT" : (STAMP_WORDS[e.run.outcome ?? ""] ?? words.title.toLocaleUpperCase("tr-TR"));
    // The stamp keeps the sentence and leaves the figures ("%1,1 bulundu; aranan …") to the result below.
    return { word, tone: words.tone, reason: plainVerdict(e).why.replace(/\s*\([^)]*\)\.$/, "."), at: "record" };
  }
  if (log.error) return { word: "TAMAMLANAMADI", tone: "north", reason: log.error, at: stopAt ?? lastArrived(log) ?? "route" };
  return null;
}

function lastArrived(log: RunLog): NodeName | null {
  const last = log.steps[log.steps.length - 1];
  return last ? last.step.node : null;
}
