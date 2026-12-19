import type { NodeName } from "@/lib/domain";
import type { StageKey } from "../stages";

/**
 * Where every node of the agent graph sits on the sea chart, and the roads between them. The roads are the real
 * edges of backend agents/graph.py: the main course a notice takes when every check says yes, the exits that take it
 * straight to the harbour (`record`) when one says no, and the quarantine detour from the guard to compliance.
 *
 * Coordinates are chart units: `u` runs along the course (start to harbour), `v` across it (negative is north, the
 * top of a wide chart). The scene turns them into world space for a wide or a tall frame.
 */
export interface ChartPoint {
  u: number;
  v: number;
}

/** How a road is drawn: the main course, an exit to the harbour, the quarantine detour, a side road. */
export type RoadKind = "main" | "exit" | "detour" | "side";

export interface Road {
  from: NodeName;
  to: NodeName;
  kind: RoadKind;
}

/** The nodes on the chart, in course order. `execute` never runs in a simulation and is left out. */
export const CHART_NODES: readonly NodeName[] = [
  "route",
  "pre_gate",
  "guard",
  "classifier",
  "reader",
  "materiality",
  "evidence",
  "merge",
  "skeptic",
  "rule_engine",
  "compliance",
  "risk_gate",
  "request_approval",
  "approval",
  "filter_action",
  "record",
];

/** The three analysts the classifier hands the notice to at the same time; the merge waits for all of them. */
export const ANALYSTS: readonly NodeName[] = ["reader", "materiality", "evidence"];

/** The harbour: every road ends here, and the decision is stamped here. */
export const HARBOUR: NodeName = "record";

/** The lane the exits run along to the harbour, south of the course. */
export const EXIT_LANE_V = 3.9;

/** The quarantine detour's arc, north of the course. */
export const DETOUR_V = -3.1;

export const POSITIONS: Readonly<Record<string, ChartPoint>> = {
  route: { u: 0, v: 0 },
  pre_gate: { u: 1.95, v: -0.55 },
  guard: { u: 4.4, v: -0.15 },
  classifier: { u: 5.9, v: 0.35 },
  reader: { u: 9.9, v: -1.55 },
  materiality: { u: 9.9, v: 0.35 },
  evidence: { u: 9.9, v: 2.25 },
  merge: { u: 12.3, v: 0.35 },
  skeptic: { u: 14.0, v: -0.35 },
  rule_engine: { u: 15.9, v: 0.15 },
  compliance: { u: 18.0, v: -0.45 },
  risk_gate: { u: 20.1, v: 0.05 },
  request_approval: { u: 21.9, v: -0.55 },
  approval: { u: 23.6, v: -0.15 },
  filter_action: { u: 8.6, v: EXIT_LANE_V - 1.25 },
  record: { u: 25.8, v: 1.9 },
};

export const ROADS: readonly Road[] = [
  { from: "route", to: "pre_gate", kind: "main" },
  { from: "pre_gate", to: "guard", kind: "main" },
  { from: "guard", to: "classifier", kind: "main" },
  ...ANALYSTS.map((a): Road => ({ from: "classifier", to: a, kind: "main" })),
  ...ANALYSTS.map((a): Road => ({ from: a, to: "merge", kind: "main" })),
  { from: "merge", to: "skeptic", kind: "main" },
  { from: "skeptic", to: "rule_engine", kind: "main" },
  { from: "rule_engine", to: "compliance", kind: "main" },
  { from: "compliance", to: "risk_gate", kind: "main" },
  { from: "risk_gate", to: "request_approval", kind: "main" },
  { from: "request_approval", to: "approval", kind: "main" },
  { from: "approval", to: "record", kind: "main" },
  { from: "guard", to: "compliance", kind: "detour" },
  { from: "classifier", to: "filter_action", kind: "side" },
  { from: "filter_action", to: "record", kind: "exit" },
  ...(["pre_gate", "guard", "classifier", "rule_engine", "compliance", "risk_gate"] as const).map((n): Road => ({ from: n, to: "record", kind: "exit" })),
];

/** The roads that lead into a node, in the order of ROADS. */
export function roadsInto(node: NodeName): Road[] {
  return ROADS.filter((r) => r.to === node);
}

/**
 * The points a road is drawn through (chart units). The main course and the side road are a single soft curve; an
 * exit drops to the lane, runs along it and rises into the harbour; the detour arcs over the course.
 */
export function roadPoints(road: Road): ChartPoint[] {
  const a = POSITIONS[road.from] as ChartPoint;
  const b = POSITIONS[road.to] as ChartPoint;
  if (road.kind === "exit") {
    // Every exit runs along the lane and rises into the harbour from the south-west, clear of the stamp's sea.
    const arrive: ChartPoint[] = [{ u: b.u - 2.5, v: EXIT_LANE_V }, { u: b.u - 1.0, v: b.v + 1.15 }, b];
    if (road.from === "filter_action") return [a, { u: a.u + 0.9, v: EXIT_LANE_V }, ...arrive];
    return [a, { u: a.u + 0.55, v: a.v + 1.2 }, { u: a.u + 1.4, v: EXIT_LANE_V }, ...arrive];
  }
  if (road.kind === "detour") return [a, { u: a.u + 1.4, v: DETOUR_V }, { u: b.u - 1.4, v: DETOUR_V }, b];
  const mid = { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 + (b.v === a.v ? 0 : 0.12 * Math.sign(b.u - a.u)) };
  return [a, mid, b];
}

/**
 * Open sea east of the harbour, where the decision is stamped at the end of the voyage (a run that breaks on a node
 * is stamped in the sea south of it). East, not south: a wide frame has width to spare, not height.
 */
export const STAMP_SEA: ChartPoint = { u: 31.7, v: 1.1 };
/** The sea south of the course, where a run that broke on a node is stamped. */
const BREAK_SEA_V = 5.4;

/** A tall chart has no sea beside the harbour to spare: its stamp comes down past the harbour, on the course's line. */
export const STAMP_SEA_TALL: ChartPoint = { u: 30.2, v: 0.7 };

/**
 * Where the stamp of a run that ended on `node` comes down: the harbour's sea, or the sea under the node it broke
 * on (on a tall chart, beside it, nearer the course).
 */
export function stampPoint(node: string, tall = false): ChartPoint {
  if (node === HARBOUR) return tall ? STAMP_SEA_TALL : STAMP_SEA;
  return { u: POSITIONS[node]?.u ?? STAMP_SEA.u, v: tall ? 3.6 : BREAK_SEA_V };
}

/**
 * The row of numbered chapter marks over the course (a wide chart): far enough north that no lamp or name above the
 * course reaches it, so a mark never meets a label. The titles themselves stand in one band along the frame's edge.
 */
export const CHAPTER_V = -4.9;

/** Where a stage's chapter mark stands: over the nodes that carry its name. */
export const STAGE_ANCHORS: Readonly<Record<StageKey, readonly NodeName[]>> = {
  received: ["route"],
  screened: ["pre_gate", "guard"],
  llm: ["classifier", "reader", "materiality", "evidence", "skeptic"],
  facts: ["merge"],
  rules: ["rule_engine", "compliance", "risk_gate"],
  decision: ["record"],
  human: ["approval"],
};

export function stageAnchor(key: StageKey): ChartPoint {
  const pts = STAGE_ANCHORS[key].map((n) => POSITIONS[n] as ChartPoint);
  return { u: pts.reduce((s, p) => s + p.u, 0) / pts.length, v: CHAPTER_V };
}

/**
 * Which side of its lamp a node's name stands on: neighbours alternate so two names never meet on the course.
 * `left` sets it beside the lamp, for a name that would otherwise fall on the lamp just under it.
 */
export type LabelSide = "above" | "below" | "left";

export const LABEL_SIDE: Readonly<Record<string, LabelSide>> = {
  route: "below",
  pre_gate: "above",
  guard: "below",
  classifier: "above",
  reader: "above",
  materiality: "left",
  evidence: "below",
  merge: "below",
  skeptic: "above",
  rule_engine: "below",
  compliance: "above",
  risk_gate: "below",
  request_approval: "above",
  approval: "below",
  filter_action: "below",
  record: "below",
};
