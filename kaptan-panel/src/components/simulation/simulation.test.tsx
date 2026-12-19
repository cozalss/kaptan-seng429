import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Explain } from "@/lib/domain";
import type { SimulationEvent } from "@/lib/domain/simulation";
import type { KaptanApi } from "@/lib/api/types";
import { mockApi, renderWithApi } from "@/components/solo/money.test-utils";
import { SimulationScreen, reduce } from "./simulation-screen";
import { applyEvent, EMPTY_LOG, outcomeWords, stageViews, type RunLog } from "./stages";
import { readinessFacts } from "./readiness";
import { looksLikeANotice } from "./notice-form";
import { RuleChain } from "./rule-chain";
import { SAMPLES } from "./samples";
import { Timeline } from "./timeline";
import { waterfallBars } from "./waterfall";

/** A real run document of the test double: the one behind a buy suggestion. */
async function e3(api: KaptanApi): Promise<Explain> {
  const card = (await api.listApprovals("all")).find((c) => c.side === "buy");
  if (!card) throw new Error("no buy suggestion in the test double");
  return api.explain(card.run_id);
}

/** The events a server sends for a finished run: accepted, every trace node at its own time, the result. */
function eventsOf(explain: Explain): SimulationEvent[] {
  const steps = explain.trace.nodes.map((n, i): SimulationEvent => ({ type: "step", at_ms: (i + 1) * 400, step: { ...n } }));
  return [{ type: "accepted", at_ms: 0, run_id: "sim-abc123", received_at: "2026-12-14T09:30:00.000Z" }, ...steps, { type: "result", at_ms: steps.length * 400 + 10, explain }];
}

function logOf(events: SimulationEvent[]): RunLog {
  return events.reduce(applyEvent, EMPTY_LOG);
}

describe("Simülasyon", () => {
  it("opens as one of the app's screens: the name, the sentence, the simulation line and an empty form", async () => {
    renderWithApi(<SimulationScreen />, mockApi({ fresh: false }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Simülasyon");
    expect(screen.getByRole("note")).toHaveTextContent("Kayda geçmez");
    expect(await screen.findByRole("option", { name: "Yeni İş İlişkisi" })).toBeInTheDocument();
    expect(screen.getByText("Başlamadı")).toBeInTheDocument();
  });

  it("will not send an incomplete notice, and a sample fills every field", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<SimulationScreen />, mockApi({ fresh: false }));
    await screen.findByRole("option", { name: "Yeni İş İlişkisi" });
    await u.click(screen.getByRole("button", { name: "Simülasyonu başlat" }));
    expect(screen.getByText("3–6 harf ya da rakam: THYAO, ASELS…")).toBeInTheDocument();
    expect(screen.getByText("Bir kategori seç.")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Yeni iş sözleşmesi" }));
    expect(screen.getByLabelText("Hisse kodu")).toHaveValue("ASELS");
    expect(screen.getByLabelText("Bildirim kategorisi (KAP konusu)")).toHaveValue("Yeni İş İlişkisi");
    expect(screen.getByText("KAPtan bunu yeni iş / ihale yolu ile okur.")).toBeInTheDocument();
  });

  it("shows each stage as the server reports it, then the decision and that a person would have been asked", async () => {
    const u = userEvent.setup({ delay: null });
    const base = mockApi({ fresh: false });
    const explain = await e3(base);
    const sent: unknown[] = [];
    const api: KaptanApi = {
      ...base,
      simulate: async (input, onEvent) => {
        sent.push(input);
        for (const e of eventsOf(explain)) onEvent(e);
      },
    };
    renderWithApi(<SimulationScreen />, api);
    await screen.findByRole("option", { name: "Yeni İş İlişkisi" });
    await u.click(screen.getByRole("button", { name: "Yeni iş sözleşmesi" }));
    await u.click(screen.getByRole("button", { name: "Simülasyonu başlat" }));
    expect(sent).toEqual([expect.objectContaining({ ticker: "ASELS", subject: "Yeni İş İlişkisi" })]);
    const stages = await screen.findByRole("list", { name: "İşleyiş aşamaları" });
    expect(within(stages).getByText("LLM analizi").closest("li")).toHaveAttribute("data-status", "done");
    expect(within(stages).getByText("İnsan onayı").closest("li")).toHaveAttribute("data-status", "waiting");
    expect(screen.getByText("sim-abc123")).toBeInTheDocument();
    // The decision closes the timeline and heads the result: the same words in both places.
    expect(screen.getAllByText(outcomeWords(explain).title)).toHaveLength(2);
    expect(screen.getByText(/Gerekirdi.*Simülasyonda sorulmadı/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "İşlem logu (ham JSON)" })).toBeInTheDocument();
    expect(screen.getByText("Tamamlandı")).toBeInTheDocument();
    // The sent notice stays beside the stages; it can be run again.
    expect(screen.getByRole("button", { name: "Yeniden çalıştır" })).toBeInTheDocument();
  });

  it("explains a failure in words and starts again with Yeniden dene", async () => {
    const u = userEvent.setup({ delay: null });
    const base = mockApi({ fresh: false });
    let calls = 0;
    const api: KaptanApi = {
      ...base,
      simulate: async (_input, onEvent) => {
        calls += 1;
        onEvent({ type: "accepted", at_ms: 0, run_id: "sim-1", received_at: "2026-12-14T09:30:00.000Z" });
        onEvent({ type: "error", detail: "Simülasyon yarıda kaldı. Hiçbir şey kaydedilmedi; yeniden deneyebilirsin." });
      },
    };
    renderWithApi(<SimulationScreen />, api);
    await screen.findByRole("option", { name: "Yeni İş İlişkisi" });
    await u.click(screen.getByRole("button", { name: "Pay geri alımı" }));
    await u.click(screen.getByRole("button", { name: "Simülasyonu başlat" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hiçbir şey kaydedilmedi");
    expect(within(screen.getByRole("list", { name: "İşleyiş aşamaları" })).getByText("LLM analizi").closest("li")).toHaveAttribute("data-status", "unreached");
    await u.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(calls).toBe(2);
  });

  it("says plainly that the test double has no agents instead of making a run up", async () => {
    const u = userEvent.setup({ delay: null });
    renderWithApi(<SimulationScreen />, mockApi({ fresh: false }));
    await screen.findByRole("option", { name: "Yeni İş İlişkisi" });
    await u.click(screen.getByRole("button", { name: "Liste dışı hisse" }));
    await u.click(screen.getByRole("button", { name: "Simülasyonu başlat" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Simülasyon gerçek arka uçla çalışır");
    expect(screen.queryByText("Paran için ne demek?")).toBeNull();
  });
});

describe("stages", () => {
  it("a pre-gate veto stops the run at the screening stage and skips the analysts", async () => {
    const explain = await e3(mockApi({ fresh: false }));
    const vetoed: Explain = {
      ...explain,
      run: { ...explain.run, outcome: "PREGATE_VETO", llm_calls: 0 },
      pre_gate: { passed: false, reasons: ["R03_UNIVERSE: hisse evren dışında — sert veto", "LLM çağrısı yapılmadı"] },
      guard: null,
      classifier: null,
      reader: null,
      materiality: null,
      skeptic: null,
      rule_decision: null,
      approval: null,
      trace: { ...explain.trace, nodes: explain.trace.nodes.filter((n) => ["route", "pre_gate", "record"].includes(n.node)) },
    };
    const views = stageViews(logOf(eventsOf(vetoed)));
    const by = Object.fromEntries(views.map((v) => [v.key, v]));
    expect(by.screened?.status).toBe("stopped");
    expect(by.screened?.note).toContain("R03_UNIVERSE");
    expect(by.llm?.status).toBe("skipped");
    expect(by.decision?.note).toBe("Ön elemede durdu");
    expect(by.human?.status).toBe("skipped");
  });

  it("before the result a stage without a report is queued, never guessed as running", () => {
    const log = logOf([{ type: "accepted", at_ms: 0, run_id: "sim-1", received_at: "2026-12-14T09:30:00.000Z" }]);
    expect(new Set(stageViews(log).map((v) => v.status))).toEqual(new Set(["queued"]));
  });

  it("while the run goes on, the stage reported last is still going: three analysts may still be at work", async () => {
    const explain = await e3(mockApi({ fresh: false }));
    const node = (name: string) => ({ ...explain.trace.nodes[0]!, node: name as never, model_id: null, latency_ms: 0, note_tr: null, status: "done" as const });
    const log = logOf([
      { type: "accepted", at_ms: 0, run_id: "sim-1", received_at: "2026-12-14T09:30:00.000Z" },
      { type: "step", at_ms: 1, step: node("route") },
      { type: "step", at_ms: 2, step: node("pre_gate") },
      { type: "step", at_ms: 3, step: { ...node("classifier"), status: "skipped" as never } },
    ]);
    const by = Object.fromEntries(stageViews(log).map((v) => [v.key, v.status]));
    expect(by).toMatchObject({ received: "done", screened: "done", llm: "active", facts: "queued" });
    render(<Timeline stages={stageViews(log)} receivedAt={null} runId={null} />);
    const llm = within(screen.getByText("LLM analizi").closest("li") as HTMLElement);
    expect(llm.getByText("Sürüyor")).toBeInTheDocument();
    // The fan-out is drawn before it reports, side by side, each awaited.
    expect(llm.getByText("aynı anda")).toBeInTheDocument();
    expect(llm.getAllByText("bekleniyor")).toHaveLength(4);
  });

  it("draws each model call on the time strip from the latency the model reported to when the server saw it end", () => {
    const step = { node: "reader", status: "done", latency_ms: 2_000, tokens_in: 1, tokens_out: 1, model_id: "gemini", prompt_version: null, cached: false, parallel_group: null, note_tr: null } as never;
    const skipped = { ...(step as object), node: "classifier", status: "skipped" } as never;
    const code = { ...(step as object), node: "merge", model_id: null } as never;
    expect(waterfallBars([{ step, atMs: 2_500 }, { step: skipped, atMs: 3 }, { step: code, atMs: 2_600 }])).toEqual([{ key: "reader-0", label: "Okuyucu", model: "gemini", startMs: 500, endMs: 2_500 }]);
  });

  it("the rule chain ticks every passed rule and opens the one that decided, seen against sought", () => {
    render(
      <RuleChain
        trace={[
          { rule: "E3.materiality", passed: true, observed: "%23,8", threshold: "≥ %5 yıllık gelir", detail_tr: "Yıllık gelirin %23,8'i." },
          { rule: "EDGE.edge_cost", passed: false, observed: "-0,9×", threshold: "≥ 1,5×", detail_tr: "Avantaj maliyeti karşılamıyor." },
        ]}
      />,
    );
    expect(screen.getByText("1 / 2 geçti")).toBeInTheDocument();
    expect(screen.getByText("kararı verdi").closest("p")).toHaveTextContent("EDGE.edge_cost kararı verdi");
    expect(screen.getByText("-0,9×")).toBeInTheDocument();
    expect(screen.getByText("≥ 1,5×")).toBeInTheDocument();
  });

  it("a text the Reader could not read as such a notice says so, never 'Beklemede'", async () => {
    const explain = await e3(mockApi({ fresh: false }));
    const lost: Explain = {
      ...explain,
      run: { ...explain.run, outcome: "HOLD" },
      approval: null,
      reader: { ...explain.reader!, status: "abstain", abstain: { reason: "out_of_scope", detail_tr: "Pay geri alımı ile ilgili olgusal bilgi yok." } },
    };
    const words = outcomeWords(lost);
    expect(words.title).toBe("Bildirim anlaşılmadı");
    expect(words.why[0]).toBe("Pay geri alımı ile ilgili olgusal bilgi yok.");
    const by = Object.fromEntries(stageViews(logOf(eventsOf(lost))).map((v) => [v.key, v]));
    expect(by.llm?.status).toBe("stopped");
    expect(by.rules?.status).toBe("done");
  });

  it("the form refuses text that is not a notice before anything is sent", () => {
    expect(looksLikeANotice("fenerbahçe şampiyon olucak mı bu arada sa")).toBe(false);
    expect(looksLikeANotice(SAMPLES.find((s) => s.id === "sozlesme")!.input.text)).toBe(true);
    expect(SAMPLES.every((s) => looksLikeANotice(s.input.text))).toBe(true);
  });

  it("a stream that closes without a result or an error is a cut connection, not a finished run", () => {
    const running = reduce(reduce({ phase: "idle", sent: null, log: EMPTY_LOG, error: null }, { type: "start", input: { ticker: "ASELS", company_name: "A", subject: "s", title: "t", text: "x" } }), { type: "end" });
    expect(running.phase).toBe("failed");
    expect(running.error).toContain("Bağlantı yarıda kesildi");
  });

  it("says the record step made a simulation result, never that it was written to Geçmiş", async () => {
    const explain = await e3(mockApi({ fresh: false }));
    const node = explain.trace.nodes[0]!;
    const log = logOf([
      { type: "accepted", at_ms: 0, run_id: "sim-rec", received_at: "2026-12-14T09:30:00.000Z" },
      { type: "step", at_ms: 5, step: { ...node, node: "record", model_id: null, note_tr: null } },
    ]);
    render(<Timeline stages={stageViews(log)} receivedAt={null} runId={null} />);
    expect(screen.getAllByText("Simülasyon sonucu oluşturuldu").length).toBeGreaterThan(0); // the card and its hover note
    expect(screen.queryByText("Geçmiş'e yazıldı")).not.toBeInTheDocument();
  });

  it("shows the readiness line: the test double has no model and no universe, and says so", async () => {
    renderWithApi(<SimulationScreen />, mockApi({ fresh: false }));
    const line = await screen.findByRole("region", { name: "Hazırlık durumu" });
    expect(line).toHaveTextContent("Eksik var");
    expect(line).toHaveTextContent("Anahtar yok");
    expect(line).toHaveTextContent("Henüz oluşmadı");
  });

  it("words a ready system: the eligible count and its day, the archive", () => {
    const facts = readinessFacts({ model: true, universe_day: "2026-12-14", eligible: 23, warming_up: false, past_disclosures: 1240, event_returns: 0, ready: true });
    expect(facts.map((f) => f.tone)).toEqual(["ok", "ok", "ok"]);
    expect(facts[1]!.value).toMatch(/^23 uygun hisse · /);
    expect(facts[2]!.value).toBe("1.240 bildirim · 0 hesaplanmış getiri");
    const warming = readinessFacts({ model: true, universe_day: null, eligible: 0, warming_up: true, past_disclosures: 0, event_returns: 0, ready: false });
    expect(warming[1]).toEqual({ label: "Hisse listesi", value: "Henüz oluşmadı: ilk hazırlık sürüyor", tone: "warn" });
  });
});
