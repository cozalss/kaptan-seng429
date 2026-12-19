"use client";

import "./simulation.css";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { isApiError } from "@/lib/api/types";
import { useApi, useApiQuery } from "@/lib/api/react";
import type { SimulationEvent, SimulationInput } from "@/lib/domain/simulation";
import { PageHeader, ScreenState } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/primitives";
import { VoyageChart } from "./chart/voyage-chart";
import { KapFeed, kapPage, type KapOrigin } from "./kap-feed";
import { EMPTY_INPUT, NoticeForm } from "./notice-form";
import { ReadinessLine } from "./readiness";
import { SimulationResult } from "./result";
import { applyEvent, EMPTY_LOG, fmtElapsed, stageViews, type RunLog } from "./stages";
import { fmtShortDate, fmtTime } from "@/lib/format";
import { Timeline } from "./timeline";
import { Waterfall, waterfallBars } from "./waterfall";

type Phase = "idle" | "running" | "done" | "failed";

interface RunState {
  phase: Phase;
  sent: SimulationInput | null;
  /** The real KAP notice it was taken from, when it was one (its page at KAP stays a click away). */
  origin?: KapOrigin | null;
  log: RunLog;
  /** Why it stopped, for the person (the server's sentence, or the connection's). */
  error: string | null;
}

type Action = { type: "start"; input: SimulationInput; origin?: KapOrigin | null } | { type: "event"; event: SimulationEvent } | { type: "end" } | { type: "fail"; message: string } | { type: "reset" };

const IDLE: RunState = { phase: "idle", sent: null, origin: null, log: EMPTY_LOG, error: null };
const CUT = "Bağlantı yarıda kesildi. Hiçbir şey kaydedilmedi; yeniden başlatabilirsin.";

export function reduce(state: RunState, action: Action): RunState {
  switch (action.type) {
    case "start":
      return { phase: "running", sent: action.input, origin: action.origin ?? null, log: EMPTY_LOG, error: null };
    case "event": {
      if (state.phase !== "running") return state;
      const log = applyEvent(state.log, action.event);
      if (action.event.type === "error") return { ...state, phase: "failed", log, error: action.event.detail };
      if (action.event.type === "result") return { ...state, phase: "done", log };
      return { ...state, log };
    }
    case "end":
      // The stream closed: without a result or an error line it was cut, not finished.
      return state.phase === "running" ? { ...state, phase: "failed", error: CUT, log: { ...state.log, error: CUT } } : state;
    case "fail":
      return state.phase === "running" ? { ...state, phase: "failed", error: action.message, log: { ...state.log, error: action.message } } : state;
    case "reset":
      return IDLE;
  }
}

/**
 * /simulation (unlisted): type a KAP notice, or pick a sample, and watch the real system read it: 1 the notice,
 * 2 the stages as the server reports them, 3 the decision and how it was reached. Nothing of it is recorded.
 */
export function SimulationScreen() {
  const api = useApi();
  const options = useApiQuery((a) => a.simulationOptions(), []);
  const readiness = useApiQuery((a) => a.simulationReadiness(), []);
  const [draft, setDraft] = useState<SimulationInput>(EMPTY_INPUT);
  const [state, dispatch] = useReducer(reduce, IDLE);
  const abort = useRef<AbortController | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const started = useRef(0);
  const [clientMs, setClientMs] = useState(0);
  const running = state.phase === "running";
  const refreshReadiness = readiness.refetch;

  useEffect(() => () => abort.current?.abort(), []);
  // After each run the facts are read again (a warm-up may have finished meanwhile); a failed read shows nothing.
  useEffect(() => {
    if (state.phase === "done" || state.phase === "failed") void refreshReadiness();
  }, [state.phase, refreshReadiness]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setClientMs(performance.now() - started.current), 200);
    return () => clearInterval(t);
  }, [running]);

  const start = useCallback(
    (input: SimulationInput, origin: KapOrigin | null = null) => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      started.current = performance.now();
      setClientMs(0);
      dispatch({ type: "start", input, origin });
      // The chart is where the run is watched: bring it into view, unless it already is.
      const el = chartRef.current;
      if (el) {
        const box = el.getBoundingClientRect();
        if (box.top < 0 || box.top > window.innerHeight * 0.4) el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      }
      api
        .simulate(input, (event) => dispatch({ type: "event", event }), ctl.signal)
        .then(() => dispatch({ type: "end" }))
        .catch((e: unknown) => {
          if (ctl.signal.aborted) return;
          dispatch({ type: "fail", message: isApiError(e) ? e.message : CUT });
        });
    },
    [api],
  );

  const cancel = () => {
    abort.current?.abort();
    dispatch({ type: "fail", message: "Simülasyonu durdurdun. Hiçbir şey kaydedilmedi." });
  };
  const edit = () => {
    if (state.sent) setDraft(state.sent);
    dispatch({ type: "reset" });
  };

  const stages = useMemo(() => stageViews(state.log), [state.log]);
  const bars = useMemo(() => waterfallBars(state.log.steps), [state.log.steps]);
  const doneCount = stages.filter((s) => s.status !== "queued" && s.status !== "unreached").length;
  const live = running ? `Çalışıyor · ${fmtElapsed(clientMs)} · ${doneCount} / ${stages.length} aşama` : state.phase === "done" ? "Tamamlandı" : state.phase === "failed" ? "Durdu" : "Başlamadı";

  return (
    <div className="sim-screen">
      <PageHeader
        name="Simülasyon"
        title="Bir bildirim yaz; KAPtan’ın onu nasıl okuyup karara bağladığını adım adım izle."
        lead={<p>Bildirim, gerçek sistemin ajanlarından, kurallarından ve para sınırlarından geçer. Hiçbir şey kaydedilmez.</p>}
      />

      <p className="sim-banner" role="note">
        <span className="sim-banner-what">Simülasyon</span> Kayda geçmez, öneri kuyruğuna ve Geçmiş’e düşmez, emir oluşmaz, bildirim gitmez. Model çağrıları gerçektir ve günlük model kotasından düşer.
      </p>
      {readiness.data ? <ReadinessLine readiness={readiness.data} /> : null}

      <div ref={chartRef} className="sim-chart-slot">
        <VoyageChart stages={stages} log={state.log} phase={state.phase} live={live} />
      </div>

      <div className="sim-grid">
        <section className="sim-card" aria-labelledby="sim-1">
          <SectionHead no={1} id="sim-1" title="Bildirim" />
          {state.phase === "idle" ? (
            <>
              <KapFeed onPick={(input, origin) => start(input, origin)} busy={running} />
              <p className="sim-or" aria-hidden>
                <span>ya da kendin yaz</span>
              </p>
            </>
          ) : null}
          {state.phase === "idle" ? (
            options.data ? (
              options.data.subjects.length ? (
                <NoticeForm value={draft} onChange={setDraft} subjects={options.data.subjects} onStart={start} busy={false} />
              ) : (
                <ScreenState kind="empty" title="Kategori listesi boş geldi.">
                  Sunucu, ajanlara giden bir KAP konusu bildirmedi; simülasyon başlatılamaz.
                </ScreenState>
              )
            ) : options.error ? (
              <ScreenState kind="error" title="Kategoriler getirilemedi." onRetry={options.refetch}>
                {options.error}
              </ScreenState>
            ) : (
              <SkeletonLines lines={6} />
            )
          ) : state.sent ? (
            <SentNotice input={state.sent} origin={state.origin ?? null} running={running} onCancel={cancel} onEdit={edit} onRerun={() => state.sent && start(state.sent, state.origin ?? null)} />
          ) : null}
        </section>

        <section className="sim-card" aria-labelledby="sim-2" aria-busy={running || undefined}>
          <SectionHead no={2} id="sim-2" title="İşleyiş" aside={<span className="sim-live tabular-nums" role="status">{live}</span>} />
          {state.phase === "idle" ? <p className="sim-quiet sim-quiet-lead">Bildirimin geçeceği yol bu. Başlattığında her ajan, sunucuda gerçekten bittiği anda yanar; süreler sunucunun ölçtüğü gerçek sürelerdir.</p> : null}
          <Timeline stages={stages} receivedAt={state.log.receivedAt} runId={state.log.runId} />
          <Waterfall bars={bars} totalMs={state.log.doneAtMs ?? clientMs} />
        </section>
      </div>

      <section className="sim-card sim-result" aria-labelledby="sim-3">
        <SectionHead no={3} id="sim-3" title="Sonuç" />
        {state.phase === "failed" ? (
          <ScreenState kind="error" title="Simülasyon tamamlanamadı." onRetry={() => state.sent && start(state.sent, state.origin ?? null)} action={<Button variant="link" onClick={edit}>Bildirimi düzenle</Button>}>
            {state.error}
          </ScreenState>
        ) : state.log.explain ? (
          <SimulationResult explain={state.log.explain} doneAtMs={state.log.doneAtMs} />
        ) : running ? (
          <ScreenState kind="loading" title="Karar bekleniyor…">
            Model yanıtları geldikçe aşamalar dolar; karar son aşamada burada görünür.
          </ScreenState>
        ) : (
          <p className="sim-quiet">Karar, gerekçesi ve sistemin her parçasının ürettiği sonuçlar burada görünecek.</p>
        )}
      </section>
    </div>
  );
}

function SectionHead({ no, id, title, aside }: { no: number; id: string; title: string; aside?: React.ReactNode }) {
  return (
    <div className="sim-section-head">
      <h2 id={id} className="sim-section-title">
        <span aria-hidden className="sim-section-no">
          {no}
        </span>
        {title}
      </h2>
      {aside}
    </div>
  );
}

/** The notice as it was sent, beside the stages it went through. */
function SentNotice({ input, origin, running, onCancel, onEdit, onRerun }: { input: SimulationInput; origin: KapOrigin | null; running: boolean; onCancel: () => void; onEdit: () => void; onRerun: () => void }) {
  return (
    <div className="sim-sent">
      {origin ? (
        <p className="sim-sent-origin">
          <span className="sim-sent-badge">Gerçek KAP bildirimi</span>
          <span className="tabular-nums">
            {fmtShortDate(origin.publishedAt)} · {fmtTime(origin.publishedAt)}
          </span>
          <a className="sim-kap-open" href={kapPage(origin.index)} target="_blank" rel="noopener noreferrer" aria-label="Bu bildirimi KAP’ta aç (yeni sekmede)">
            KAP’ta aç <span aria-hidden>↗</span>
          </a>
        </p>
      ) : null}
      <p className="u-caption">
        <span className="code">{input.ticker}</span> · {input.company_name}
      </p>
      <p className="sim-sent-title">{input.title}</p>
      <p className="sim-sent-subject">{input.subject}</p>
      <blockquote className="sim-sent-text">{input.text}</blockquote>
      <div className="sim-form-actions">
        {running ? (
          <Button variant="secondary" onClick={onCancel}>
            Durdur
          </Button>
        ) : (
          <>
            <Button variant="primary" onClick={onRerun}>
              Yeniden çalıştır
            </Button>
            <Button variant="secondary" onClick={onEdit}>
              Yeni bildirim
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
