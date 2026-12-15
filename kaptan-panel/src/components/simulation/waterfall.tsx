import { NODE_LABELS } from "@/lib/domain";
import type { SimulationStep } from "@/lib/domain/simulation";
import { fmtElapsed } from "./stages";

export interface WaterfallBar {
  key: string;
  label: string;
  model: string;
  /** Real ms since the server started the run. */
  startMs: number;
  endMs: number;
}

/**
 * The model calls on one time axis. Each bar ends when the server reported the node (`at_ms`) and starts the latency
 * the model reported before that: both measured, nothing drawn that the server did not send.
 */
export function waterfallBars(steps: ReadonlyArray<{ step: SimulationStep; atMs: number }>): WaterfallBar[] {
  return steps
    .filter(({ step }) => step.model_id !== null && step.latency_ms !== null && step.status !== "skipped")
    .map(({ step, atMs }, i) => ({
      key: `${step.node}-${i}`,
      label: NODE_LABELS[step.node].tr,
      model: step.model_id as string,
      startMs: Math.max(0, atMs - (step.latency_ms as number)),
      endMs: atMs,
    }));
}

const TICK_CHOICES = [500, 1000, 2000, 5000, 10_000, 20_000];

function ticksFor(totalMs: number): number[] {
  const step = TICK_CHOICES.find((t) => totalMs / t <= 6) ?? 30_000;
  return Array.from({ length: Math.floor(totalMs / step) + 1 }, (_, i) => i * step);
}

/** "Zaman şeridi": which agents waited for which, and which ran side by side. */
export function Waterfall({ bars, totalMs }: { bars: readonly WaterfallBar[]; totalMs: number }) {
  if (!bars.length) return null;
  const span = Math.max(totalMs, ...bars.map((b) => b.endMs), 1);
  const pct = (ms: number) => `${(ms / span) * 100}%`;
  return (
    <figure className="sim-wf" aria-labelledby="sim-wf-title">
      <figcaption id="sim-wf-title" className="sim-wf-title">
        Zaman şeridi <span className="sim-wf-sub">model çağrıları, sunucunun ölçtüğü gerçek sürelerle</span>
      </figcaption>
      <ol className="sim-wf-rows">
        {bars.map((b) => (
          <li key={b.key} className="sim-wf-row">
            <span className="sim-wf-label">{b.label}</span>
            <span className="sim-wf-track" aria-hidden>
              <span className="sim-wf-bar" style={{ left: pct(b.startMs), width: `max(4px, ${pct(b.endMs - b.startMs)})` }}>
                <span className="sim-wf-bar-time tabular-nums">{fmtElapsed(b.endMs - b.startMs)}</span>
              </span>
            </span>
            <span className="sr-only">
              {b.label}, {b.model}: {fmtElapsed(b.startMs)} ile {fmtElapsed(b.endMs)} arasında.
            </span>
          </li>
        ))}
      </ol>
      <div className="sim-wf-axis" aria-hidden>
        <span />
        <span className="sim-wf-ticks">
          {ticksFor(span).map((t) => (
            <span key={t} className="sim-wf-tick tabular-nums" style={{ left: pct(t) }}>
              {t === 0 ? "0" : fmtElapsed(t)}
            </span>
          ))}
        </span>
      </div>
    </figure>
  );
}
