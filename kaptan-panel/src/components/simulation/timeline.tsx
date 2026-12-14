import { NODE_LABELS } from "@/lib/domain";
import { fmtDateTime, fmtInt, fmtLatency } from "@/lib/format";
import { STEP_WORDS } from "@/components/proposal/details";
import { cn } from "@/lib/utils";
import { fmtElapsed, type StageStatus, type StageView } from "./stages";

/** The step words of the proposal page, except `record`: a simulation writes nothing to Geçmiş. */
const SIM_STEP_WORDS: Readonly<Record<keyof typeof STEP_WORDS, string>> = { ...STEP_WORDS, record: "Simülasyon sonucu oluşturuldu" };

const STATUS_WORDS:Readonly<Record<StageStatus, string>> = {
  queued: "Sırada",
  done: "Tamam",
  stopped: "Burada durdu",
  failed: "Tamamlanamadı",
  waiting: "Onay beklerdi",
  skipped: "Bu yola girmedi",
  unreached: "Ulaşılmadı",
};

const GLYPH: Readonly<Record<StageStatus, string>> = {
  queued: "",
  done: "✓",
  stopped: "■",
  failed: "✗",
  waiting: "…",
  skipped: "–",
  unreached: "",
};

/**
 * Step 2, "İşleyiş": the seven stages in order, each with the real graph nodes that ran in it, their model and the
 * latency the model reported; on the right, when the stage finished (real ms since the server started the run).
 */
export function Timeline({ stages, receivedAt, runId }: { stages: readonly StageView[]; receivedAt: string | null; runId: string | null }) {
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
            {s.note ? <p className={cn("sim-stage-note", (s.status === "stopped" || s.status === "failed") && "sim-stage-note-stop")}>{s.note}</p> : null}
            {s.steps.length ? (
              <ul className="sim-nodes" aria-label={`${s.title}: adımlar`}>
                {s.steps.map((n, k) => (
                  <li key={`${n.node}-${k}`} className="sim-node">
                    <span aria-label={n.status === "done" ? "tamam" : n.status === "failed" ? "tamamlanamadı" : "bekliyor"} className={cn("sim-node-glyph", n.status === "failed" && "text-north", n.status === "done" && "text-gain")}>
                      {n.status === "done" ? "✓" : n.status === "failed" ? "✗" : "…"}
                    </span>
                    <span className="min-w-0">
                      <span className="text-ink">{SIM_STEP_WORDS[n.node]}</span>
                      <span className="text-muted"> · {NODE_LABELS[n.node].kind === "llm" ? "model" : NODE_LABELS[n.node].kind === "human" ? "insan" : "kod"}</span>
                      {n.note_tr && s.note !== n.note_tr ? <span className="text-ink-soft"> — {n.note_tr}</span> : null}
                      <NodeMeta model={n.model_id} latency={n.latency_ms} tokens={n.tokens_in + n.tokens_out} parallel={n.parallel_group !== null} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function NodeMeta({ model, latency, tokens, parallel }: { model: string | null; latency: number | null; tokens: number; parallel: boolean }) {
  const parts = [model, model && latency !== null ? fmtLatency(latency) : null, tokens > 0 ? `${fmtInt(tokens)} token` : null, parallel ? "paralel" : null].filter(Boolean);
  return parts.length ? <span className="block text-muted tabular-nums">{parts.join(" · ")}</span> : null;
}
