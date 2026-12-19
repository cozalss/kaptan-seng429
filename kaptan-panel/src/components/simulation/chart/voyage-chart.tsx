"use client";

import "./chart.css";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CREW, portraitSrcSet } from "@/lib/crew";
import { fmtElapsed, type RunLog, type StageView } from "../stages";
import { LABEL_SIDE } from "./chart-layout";
import { chartModel, type ChartModel, type ChartPin, type RunPhase } from "./chart-model";
import type { ChartPalette, ChartScene } from "./chart-scene";

const CHART_URL = "/sim/harita-1920.webp";
const TOKENS = ["paper", "panel", "ink", "brand", "north", "gain", "loss", "ochre", "muted"] as const;

let drawable: boolean | null = null;
/** WebGL 2 is there and gives a context; asked once, without touching a canvas where the API is missing (jsdom). */
function canDraw(): boolean {
  if (drawable !== null) return drawable;
  if (typeof window === "undefined" || typeof window.WebGL2RenderingContext === "undefined") return (drawable = false);
  try {
    drawable = Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    drawable = false;
  }
  return drawable;
}
const never = () => () => {};
const onServer = () => false;

/** The page's colour tokens as the browser resolved them (rgb()), so any notation in the CSS works. */
function readPalette(el: HTMLElement): ChartPalette {
  const probe = document.createElement("span");
  probe.style.display = "none";
  el.appendChild(probe);
  const out = {} as Record<(typeof TOKENS)[number], string>;
  for (const t of TOKENS) {
    probe.style.color = `var(--${t})`;
    out[t] = getComputedStyle(probe).color || "#888";
  }
  probe.remove();
  const [r = 255, g = 255, b = 255] = (out.paper.match(/[\d.]+/g) ?? []).map(Number);
  const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
  return { ...out, dark };
}

/**
 * The voyage chart of /simulation: the agent graph as a sea chart on the table, drawn with three.js (chart-scene.ts).
 * It shows only what the server sent: a lamp lights when its node reports, a road is inked when the notice took it,
 * the decision is stamped where the run ended. Decorative for assistive tech: the stage list below says the same in
 * words. Without WebGL it is simply not drawn.
 */
export function VoyageChart({ stages, log, phase, live }: { stages: readonly StageView[]; log: RunLog; phase: RunPhase; live: string }) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const scene = useRef<ChartScene | null>(null);
  const drawn = useSyncExternalStore(never, canDraw, onServer);
  const [broken, setBroken] = useState(false);
  const supported = drawn && !broken;
  const [ready, setReady] = useState(false);
  const model = useMemo(() => chartModel(stages, log, phase), [stages, log, phase]);
  const latest = useRef(model);

  useEffect(() => {
    latest.current = model;
    scene.current?.setModel(model);
  }, [model]);

  useEffect(() => {
    if (!supported || !host.current || !overlay.current) return;
    const el = host.current;
    const over = overlay.current;
    let alive = true;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const repaint = () => scene.current?.setPalette(readPalette(el));
    const themes = new MutationObserver(repaint);

    void import("./chart-scene")
      .then(({ ChartScene }) => {
        if (!alive) return;
        const s = new ChartScene(el, over, { reducedMotion: motion.matches, chartUrl: CHART_URL, palette: readPalette(el) });
        scene.current = s;
        s.setModel(latest.current);
        setReady(true);
        themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
        scheme.addEventListener("change", repaint);
      })
      .catch(() => alive && setBroken(true));

    return () => {
      alive = false;
      themes.disconnect();
      scheme.removeEventListener("change", repaint);
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
    };
  }, [supported]);

  if (!supported) return null;
  return (
    <figure className="vc" ref={host} data-ready={ready || undefined} data-phase={phase} aria-hidden="true">
      <div className="vc-overlay" ref={overlay}>
        <Overlay model={model} live={hudLine(phase, live, log.doneAtMs)} />
      </div>
    </figure>
  );
}

/** The chart's title line: the course before a run, the screen's live line during one, the total after. */
function hudLine(phase: RunPhase, live: string, doneAtMs: number | null): string {
  if (phase === "idle") return "Rota çizildi · bildirim bekleniyor";
  if (phase === "done" && doneAtMs !== null) return `Limana vardı · ${msWords(doneAtMs)}`;
  return live;
}

/** A server time as it reads best: "7 ms" under a second, "2,0 sn" above. */
function msWords(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : fmtElapsed(ms);
}

/** The chapter the run is in: the stage in progress, else the last one the server finished. */
function currentChapter(model: ChartModel): { index: number; title: string; key: string } | null {
  const live = model.stages.findIndex((s) => s.status === "active" || s.status === "waiting");
  const at = live >= 0 ? live : model.stages.findLastIndex((s) => s.atMs !== null);
  const s = model.stages[at];
  return s ? { index: at + 1, title: s.title, key: s.key } : null;
}

function Overlay({ model, live }: { model: ChartModel; live: string }) {
  const agent = model.lastAgent ? model.pins.find((p) => p.node === model.lastAgent) : undefined;
  const chapter = model.phase === "running" ? currentChapter(model) : null;
  return (
    <>
      {/* Film look, under the type: a vignette always, a grade and grain while the run is watched from the boat. */}
      <div className="vc-fx" aria-hidden="true">
        <i className="vc-vignette" />
        <i className="vc-grade" />
        <i className="vc-grain" />
      </div>

      {model.stages.map((s, i) => (
        <div key={s.key} className="vc-anchor vc-mark" data-anchor="stage" data-stage={s.key} data-status={s.status} style={{ "--i": i } as CSSProperties}>
          <span className="vc-mark-no tabular-nums">{i + 1}</span>
        </div>
      ))}

      {model.pins.map((p) => (
        <div key={p.node} className="vc-anchor vc-node" data-anchor="node" data-node={p.node} data-state={p.state} data-kind={p.kind} data-side={LABEL_SIDE[p.node] ?? "below"}>
          <span className="vc-node-box">
            <span className="vc-node-label">{p.label}</span>
            {p.atMs !== null && (p.state === "done" || p.state === "stopped" || p.state === "waiting") ? <span className="vc-node-ms tabular-nums">{msWords(p.atMs)}</span> : null}
          </span>
        </div>
      ))}

      {agent && model.stamp === null ? <CrewCard key={agent.node} pin={agent} /> : null}

      {model.stamp ? (
        <div key={`${model.stamp.at}-${model.stamp.word}`} className="vc-anchor vc-stamp" data-anchor="stamp" data-node={model.stamp.at} data-tone={model.stamp.tone}>
          <span className="vc-stamp-ink">
            <span className="vc-stamp-word">{model.stamp.word}</span>
            {model.stamp.reason ? <span className="vc-stamp-reason">{model.stamp.reason}</span> : null}
          </span>
        </div>
      ) : null}

      {/* The chapters, in one band along the foot of the frame; each number stands over its stretch of the course too. */}
      <ol className="vc-chapters" data-furniture="">
        {model.stages.map((s, i) => (
          <li key={s.key} className="vc-chapter" data-status={s.status}>
            <span className="vc-chapter-no tabular-nums">{i + 1}</span>
            <span className="vc-chapter-title">{s.title}</span>
          </li>
        ))}
      </ol>

      <div className="vc-letterbox" aria-hidden="true">
        <i />
        <i />
      </div>

      <div className="vc-hud" data-furniture="">
        <p className="vc-eyebrow">Seyir haritası</p>
        <p className="vc-live tabular-nums">{live}</p>
      </div>

      <div className="vc-key-block" data-furniture="">
        <ul className="vc-legend">
          <li>
            <i className="vc-key vc-key-llm" />
            <span>
              Ajan<span className="vc-long"> · model okur</span>
            </span>
          </li>
          <li>
            <i className="vc-key vc-key-code" />
            <span>
              Kod<span className="vc-long"> · kural işletir</span>
            </span>
          </li>
          <li>
            <i className="vc-key vc-key-human" />
            <span>
              İnsan<span className="vc-long"> onayı</span>
            </span>
          </li>
          <li>
            <i className="vc-key vc-key-road" />
            <span>
              <span className="vc-long">Bildirimin </span>
              <span className="vc-short">Yol</span>
              <span className="vc-long">yolu</span>
            </span>
          </li>
        </ul>
        <p className="vc-caption">Her işaret, sunucu o adımı bitirdiği anda yanar.</p>
      </div>

      {chapter ? (
        <p key={chapter.key} className="vc-title-card">
          <span className="vc-title-card-no tabular-nums">Aşama {chapter.index}</span>
          <span className="vc-title-card-name">{chapter.title}</span>
        </p>
      ) : null}
    </>
  );
}

/** The crew member who reported last, at their lighthouse: who they are and what the server says they did. */
function CrewCard({ pin }: { pin: ChartPin }) {
  const member = CREW.find((m) => m.agent === pin.node);
  if (!member) return null;
  const step = pin.step;
  const said = [step?.model_id?.split("/").pop(), step?.latency_ms != null ? msWords(step.latency_ms) : null].filter(Boolean).join(" · ");
  return (
    <div className="vc-anchor vc-crew" data-anchor="crew" data-node={pin.node}>
      <span className="vc-crew-card">
        <picture>
          <source type="image/avif" srcSet={portraitSrcSet(member, "avif", [96, 136])} sizes="44px" />
          <source type="image/webp" srcSet={portraitSrcSet(member, "webp", [96, 136])} sizes="44px" />
          <img src={`${member.portraitBase}-136.jpg`} alt="" width={44} height={58} className="vc-crew-face" decoding="async" />
        </picture>
        <span className="vc-crew-text">
          <span className="vc-crew-name">
            <span className="vc-crew-no">{member.number}</span> {member.name}
          </span>
          {said ? <span className="vc-crew-said tabular-nums">{said}</span> : null}
          {step?.note_tr ? <span className="vc-crew-note">{step.note_tr}</span> : null}
        </span>
      </span>
    </div>
  );
}
