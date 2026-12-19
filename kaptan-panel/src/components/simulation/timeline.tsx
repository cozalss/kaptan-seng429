import { NODE_LABELS, type Explain, type NodeName } from "@/lib/domain";
import type { SimulationStep } from "@/lib/domain/simulation";
import { fmtDateTime, fmtInt, fmtLatency } from "@/lib/format";
import { STEP_WORDS } from "@/components/proposal/details";
import { cn } from "@/lib/utils";
import { explainAgent, plainNote } from "./agent-explain";
import { findingOf, nextNames } from "./agent-findings";
import { fmtElapsed, GHOSTS, LANES, type StageStatus, type StageView } from "./stages";

/** The step words of the proposal page, except `record`: a simulation writes nothing to Geçmiş. */
const SIM_STEP_WORDS: Readonly<Record<NodeName, string>> = { ...STEP_WORDS, record: "Simülasyon sonucu oluşturuldu" };

const STATUS_WORDS: Readonly<Record<StageStatus, string>> = {
  queued: "Sırada",
  active: "Sürüyor",
  done: "Tamam",
  stopped: "Burada durdu",
  failed: "Tamamlanamadı",
  waiting: "Onay beklerdi",
  skipped: "Bu yola girmedi",
  unreached: "Ulaşılmadı",
};

const GLYPH: Readonly<Record<StageStatus, string>> = {
  queued: "",
  active: "",
  done: "✓",
  stopped: "■",
  failed: "✗",
  waiting: "…",
  skipped: "–",
  unreached: "",
};

const KIND_WORDS = { llm: "model", code: "kod", human: "insan" } as const;

/** A node on the map: what it reported, or that it has not (yet). */
type AgentState = "done" | "failed" | "waiting" | "skipped" | "pending" | "awaited" | "notrun";

function agentState(step: SimulationStep | undefined, stage: StageStatus): AgentState {
  if (step) return step.status === "failed" ? "failed" : step.status === "waiting" ? "waiting" : step.status === "skipped" ? "skipped" : "done";
  if (stage === "active") return "awaited";
  return stage === "queued" ? "pending" : "notrun";
}

const AGENT_WORDS: Readonly<Record<AgentState, string>> = {
  done: "tamam",
  failed: "tamamlanamadı",
  waiting: "bekliyor",
  skipped: "gerekmedi",
  pending: "sırada",
  awaited: "bekleniyor",
  notrun: "çalışmadı",
};

/**
 * Step 2, "İşleyiş": the seven stages in order, and in each the graph's real nodes drawn as a small map. Every node of
 * the main road is drawn from the start and fills in when the server reports it (the analysts that ran at the same
 * time side by side); on the right of a stage, when it finished (real ms since the server started the run).
 */
export function Timeline({ stages, receivedAt, runId, explain = null }: { stages: readonly StageView[]; receivedAt: string | null; runId: string | null; explain?: Explain | null }) {
  const ran = new Set<NodeName>(stages.flatMap((s) => s.steps.map((n) => n.node)));
  return (
    <ol className="sim-timeline" aria-label="İşleyiş aşamaları">
      {stages.map((s, i) => (
        <li key={s.key} className="sim-stage" data-status={s.status}>
          <span aria-hidden className="sim-stage-mark">
            {GLYPH[s.status] || i + 1}
          </span>
          <div className="sim-stage-body">
            <div className="sim-stage-head">
              <h3 className="sim-stage-title">{s.title}</h3>
              <span className="sim-stage-state">
                {STATUS_WORDS[s.status]}
                {s.atMs !== null ? <span className="sim-stage-at tabular-nums"> · {fmtElapsed(s.atMs)}</span> : null}
              </span>
            </div>
            {s.key === "received" && receivedAt ? (
              <p className="sim-stage-what tabular-nums">
                {fmtDateTime(receivedAt)} · <span className="code">{runId}</span>
              </p>
            ) : s.status === "queued" || s.status === "unreached" ? (
              <p className="sim-stage-what">{s.what}</p>
            ) : null}
            {s.note ? <p className={cn("sim-stage-note", (s.status === "stopped" || s.status === "failed") && "sim-stage-note-stop")}>{plainNote(s.note) ?? s.note}</p> : null}
            <AgentLanes stage={s} explain={explain} ran={ran} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The stage's nodes in road order; a lane of several is the fan-out that ran at the same time. */
function AgentLanes({ stage, explain, ran }: { stage: StageView; explain: Explain | null; ran: ReadonlySet<NodeName> }) {
  const last = (node: NodeName) => [...stage.steps].reverse().find((n) => n.node === node);
  const lanes = LANES[stage.key]
    .map((lane) => lane.filter((node) => GHOSTS.has(node) || last(node)))
    .filter((lane) => lane.length > 0);
  if (!lanes.length) return null;
  return (
    <ul className="sim-lanes" aria-label={`${stage.title}: adımlar`}>
      {lanes.map((lane, k) =>
        lane.length > 1 ? (
          <li key={k} className="sim-lane-group">
            <span className="sim-lane-group-label">aynı anda</span>
            <ul className="sim-lane-stack">
              {lane.map((node) => (
                <Agent key={node} node={node} step={last(node)} stage={stage} explain={explain} ran={ran} />
              ))}
            </ul>
          </li>
        ) : (
          <Agent key={k} node={lane[0] as NodeName} step={last(lane[0] as NodeName)} stage={stage} explain={explain} ran={ran} />
        ),
      )}
    </ul>
  );
}

function Agent({ node, step, stage, explain, ran }: { node: NodeName; step: SimulationStep | undefined; stage: StageView; explain: Explain | null; ran: ReadonlySet<NodeName> }) {
  const state = agentState(step, stage.status);
  const kind = NODE_LABELS[node].kind;
  const lastStep = stage.steps[stage.steps.length - 1];
  const stopsHere = stage.status === "stopped" && lastStep?.node === node;
  const said = step ? (findingOf(node, explain) ?? step.note_tr ?? SIM_STEP_WORDS[node]) : null;
  const tip = explainAgent(node, state, said, stopsHere, stage.note, step ? nextNames(node, ran) : []);
  const tipId = `sim-tip-${stage.key}-${node}`;
  return (
    <li className="sim-agent" data-state={state} data-kind={kind} tabIndex={0} aria-describedby={tipId}>
      <span className="sim-agent-head">
        <span aria-hidden className="sim-agent-dot" />
        <span className="sim-agent-name">{NODE_LABELS[node].tr}</span>
        <span className="sim-agent-kind">{KIND_WORDS[kind]}</span>
      </span>
      {/* Before anything ran the stage already says "Sırada": the card only names the agent. */}
      <span className={cn("sim-agent-line", state === "pending" && "sr-only")}>
        {step ? SIM_STEP_WORDS[node] : AGENT_WORDS[state]}
        {step ? <span className="sr-only"> ({AGENT_WORDS[state]})</span> : null}
      </span>
      {step?.note_tr && stage.note !== step.note_tr ? <span className="sim-agent-note">{plainNote(step.note_tr) ?? step.note_tr}</span> : null}
      {step ? <AgentMeta model={step.model_id} latency={step.latency_ms} tokens={step.tokens_in + step.tokens_out} /> : null}
      <span role="tooltip" id={tipId} className="sim-tip">
        <span className="sim-tip-title">{NODE_LABELS[node].tr}</span>
        <TipRow label="Ne yapar?" text={tip.what} />
        <TipRow label="Neden?" text={tip.why} />
        <TipRow label="Bu sefer ne oldu?" text={tip.happened} />
        <TipRow label="Sonra?" text={tip.next} />
      </span>
    </li>
  );
}

function AgentMeta({ model, latency, tokens }: { model: string | null; latency: number | null; tokens: number }) {
  const parts = [model, model && latency !== null ? fmtLatency(latency) : null, tokens > 0 ? `${fmtInt(tokens)} token` : null].filter(Boolean);
  return parts.length ? <span className="sim-agent-meta tabular-nums">{parts.join(" · ")}</span> : null;
}

function TipRow({ label, text }: { label: string; text: string }) {
  return (
    <span className="sim-tip-row">
      <span className="sim-tip-label">{label}</span> {text}
    </span>
  );
}
