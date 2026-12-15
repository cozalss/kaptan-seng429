import type { Explain, NodeName, RunOutcome } from "@/lib/domain";
import type { SimulationEvent, SimulationStep } from "@/lib/domain/simulation";

/**
 * The seven stages of the /simulation timeline, each made of the graph's real nodes (backend agents/graph.py).
 * A stage's state comes only from what the server sent: nothing here guesses which node is running now.
 */
export type StageKey = "received" | "screened" | "llm" | "facts" | "rules" | "decision" | "human";

export interface StageDef {
  key: StageKey;
  title: string;
  /** What the stage is, in one line, for the person watching. */
  what: string;
  nodes: readonly NodeName[];
}

export const STAGES: readonly StageDef[] = [
  { key: "received", title: "Bildirim alındı", what: "Konu başlığına göre hangi yoldan okunacağı seçilir.", nodes: ["route"] },
  { key: "screened", title: "İçerik okundu ve tarandı", what: "Hisse listesi, tedbirler ve metindeki gizli talimatlar; model çağrısı yok.", nodes: ["pre_gate", "guard"] },
  { key: "llm", title: "LLM analizi", what: "Tür tanınır; okuyucu, önemlilik ve kanıt ajanları birlikte çalışır; şüpheci karşı çıkar.", nodes: ["classifier", "reader", "materiality", "evidence", "skeptic"] },
  { key: "facts", title: "Bilgiler birleştirildi", what: "Okunan rakamlar, fiyat ve geçmiş olaylar tek bir tabloda toplanır.", nodes: ["merge"] },
  { key: "rules", title: "Kurallar değerlendirildi", what: "Kod ile yazılmış kurallar, uyum kontrolü ve para sınırları.", nodes: ["rule_engine", "compliance", "risk_gate", "filter_action"] },
  { key: "decision", title: "Karar oluşturuldu", what: "Önerilir, işlem yapılmaz ya da beklenir.", nodes: ["request_approval", "record"] },
  { key: "human", title: "İnsan onayı", what: "Bir öneri çıkarsa gerçek sistemde senin onayına düşer.", nodes: ["approval"] },
];

/**
 * How a stage's nodes are drawn, in the graph's order (backend agents/graph.py): each inner list is one step of the
 * road; a list of several ran at the same time (the analysts' fan-out). Nodes in GHOSTS are drawn before they report,
 * so the whole map is visible from the start; the others appear only if the road went through them.
 */
export const LANES: Readonly<Record<StageKey, readonly (readonly NodeName[])[]>> = {
  received: [["route"]],
  screened: [["pre_gate"], ["guard"]],
  llm: [["classifier"], ["reader", "materiality", "evidence"], ["skeptic"]],
  facts: [["merge"]],
  rules: [["rule_engine"], ["compliance"], ["risk_gate"], ["filter_action"]],
  decision: [["request_approval"], ["record"]],
  human: [["approval"]],
};
export const GHOSTS: ReadonlySet<NodeName> = new Set<NodeName>(["route", "pre_gate", "guard", "classifier", "reader", "materiality", "evidence", "skeptic", "merge", "rule_engine", "compliance", "risk_gate", "record", "approval"]);

/** `active`: the stage the server reported last while the run is still going; more of its nodes may still report. */
export type StageStatus = "queued" | "active" | "done" | "stopped" | "failed" | "waiting" | "skipped" | "unreached";

export interface StageView extends StageDef {
  status: StageStatus;
  steps: SimulationStep[];
  /** Real ms since the server started the run, when the stage's last node finished; null before. */
  atMs: number | null;
  /** One line under the title once there is something to say. */
  note: string | null;
}

export interface RunLog {
  runId: string | null;
  receivedAt: string | null;
  steps: Array<{ step: SimulationStep; atMs: number }>;
  explain: Explain | null;
  /** Real ms when the result arrived. */
  doneAtMs: number | null;
  error: string | null;
}

export const EMPTY_LOG: RunLog = { runId: null, receivedAt: null, steps: [], explain: null, doneAtMs: null, error: null };

/** Fold one server event into the log (pure: the screen keeps the log in a reducer). */
export function applyEvent(log: RunLog, e: SimulationEvent): RunLog {
  switch (e.type) {
    case "accepted":
      return { ...log, runId: e.run_id, receivedAt: e.received_at };
    case "step":
      return { ...log, steps: [...log.steps, { step: e.step, atMs: e.at_ms }] };
    case "result":
      return { ...log, explain: e.explain, doneAtMs: e.at_ms };
    case "error":
      return { ...log, error: e.detail };
  }
}

const ANALYST_EVENTS = new Set(["E1", "E2", "E3", "E4"]);

/** The Reader's reasons that mean "this text is not such a notice", not "a figure is missing". */
const NOT_UNDERSTOOD = new Set(["out_of_scope", "suspected_injection", "insufficient_text"]);

/**
 * The Reader read the text and found no notice of this kind in it (typed nonsense, another subject, an order to the
 * model): its own sentence, or null. Then the run did not wait for anything: it had nothing to decide on.
 */
export function notUnderstood(e: Explain): string | null {
  const a = e.reader?.status === "abstain" ? e.reader.abstain : null;
  return a && NOT_UNDERSTOOD.has(a.reason) && e.run.outcome !== "PROPOSE" ? a.detail_tr : null;
}

/** Did this stage end the run on a "no"? Read from the finished document only. */
function stoppedHere(key: StageKey, e: Explain): string | null {
  if (key === "screened") {
    if (e.pre_gate && !e.pre_gate.passed) return e.pre_gate.reasons[0] ?? "Ön elemede durdu.";
    if (e.guard?.quarantined) return "Metinde gizli talimat bulundu: karantinaya alındı, hiçbir ajana gitmedi.";
  }
  if (key === "llm" && e.classifier && !ANALYST_EVENTS.has(e.classifier.event_type)) return "Para kararı gerektiren bir tür değil: ajanlara gitmedi.";
  if (key === "llm" && notUnderstood(e)) return "Okuyucu metinde bu konuya ait bir bilgi bulamadı.";
  // A text the Reader could not read as a notice already stopped at the analysts; the rules only wrote that down.
  if (key === "rules" && e.run.outcome !== "PROPOSE" && e.rule_decision && !notUnderstood(e)) return e.rule_decision.outcome === "HOLD" ? "Kurallar karar veremedi: beklemede." : "Kurallar işlem önermedi.";
  return null;
}

/**
 * The timeline as the person sees it, from the events so far. Before the result a stage is "queued" until one of its
 * nodes reports; after it, a stage none of whose nodes ran is "skipped" (the graph took another road); after an error
 * it is "unreached".
 */
export function stageViews(log: RunLog): StageView[] {
  const e = log.explain;
  const going = !e && !log.error;
  // The furthest stage the server has reported from: while the run goes on, its other nodes may still report.
  const front = going ? Math.max(-1, ...STAGES.map((d, i) => (log.steps.some((s) => d.nodes.includes(s.step.node)) ? i : -1))) : -1;
  return STAGES.map((def, index) => {
    const own = log.steps.filter((s) => def.nodes.includes(s.step.node));
    const steps = own.map((s) => s.step);
    const atMs = own.length ? Math.max(...own.map((s) => s.atMs)) : null;
    const failed = steps.find((s) => s.status === "failed");
    let status: StageStatus;
    let note: string | null = null;
    if (failed) {
      status = "failed";
      note = failed.note_tr ?? "Bir adım tamamlanamadı.";
    } else if (steps.some((s) => s.status === "waiting")) status = "waiting";
    else if (steps.length) status = index === front ? "active" : "done";
    else status = e ? "skipped" : log.error ? "unreached" : "queued";
    if (e && def.key === "decision") {
      status = "done";
      note = outcomeWords(e).title;
    } else if (e && def.key === "human") {
      status = e.approval ? "waiting" : "skipped";
      note = e.approval ? "Gerçek sistemde senin onayına düşerdi. Simülasyonda sorulmaz, hiçbir kuyruğa girmez." : "Öneri çıkmadığı için onay gerekmedi.";
    } else if (e && status === "done") {
      const why = stoppedHere(def.key, e);
      if (why) {
        status = "stopped";
        note = why;
      }
    }
    return { ...def, status, steps, atMs, note };
  });
}

/** The decision in words, from the finished document (nothing here invents a figure). */
export function outcomeWords(e: Explain): { title: string; tone: "gain" | "loss" | "neutral" | "north"; why: string[] } {
  const outcome: RunOutcome | null = e.run.outcome;
  const failed = e.rule_decision?.trace.filter((t) => !t.passed).map((t) => t.detail_tr) ?? [];
  const lost = notUnderstood(e);
  if (lost) {
    const doubt = e.skeptic?.strongest_counterargument_tr;
    return { title: "Bildirim anlaşılmadı", tone: "north", why: [lost, ...(doubt ? [doubt] : []), "Okunacak bir olay olmadığı için hiçbir işlem önerilmedi."] };
  }
  switch (outcome) {
    case "PROPOSE": {
      const card = e.approval;
      const sell = card?.side === "sell";
      return { title: sell ? "Sat önerisi" : "Al önerisi", tone: sell ? "loss" : "gain", why: [card?.headline_tr, card?.skeptic_note_tr].filter((x): x is string => Boolean(x)) };
    }
    case "PREGATE_VETO":
      return { title: "Ön elemede durdu", tone: "north", why: e.pre_gate?.reasons ?? [] };
    case "QUARANTINED":
      return {
        title: "Karantinaya alındı",
        tone: "north",
        why: [e.guard ? `Gizli talimat taraması: ${e.guard.regex_hits.length ? e.guard.regex_hits.join(" · ") : "model puanı yüksek"}.` : "Metin güvenlik kontrolünden geçmedi.", e.compliance?.summary_tr].filter((x): x is string => Boolean(x)),
      };
    case "NO_TRADE":
      return { title: "İşlem yok", tone: "neutral", why: failed.length ? failed : [e.classifier?.rationale_tr ?? "Para kararı gerektiren bir haber değil."] };
    case "HOLD":
      return { title: "Beklemede", tone: "neutral", why: failed.length ? failed : failedSteps(e) };
    default:
      return { title: "Sonuç yok", tone: "neutral", why: [] };
  }
}

function failedSteps(e: Explain): string[] {
  const notes = e.trace.nodes.filter((n) => n.status === "failed" && n.note_tr).map((n) => n.note_tr as string);
  return notes.length ? notes : ["Karar için gereken bir bilgi eksik kaldı."];
}

/** "+2,4 sn" style offset of a real elapsed time. */
export function fmtElapsed(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? `${s.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} sn` : `${Math.round(s).toLocaleString("tr-TR")} sn`;
}
