import { ApprovalDecision, TicketMarkInput, type Me, type TicketEntry } from "@/lib/domain";
import { MOCK_USER } from "@/lib/auth/mock-user";
import { ApiError, type KaptanApi } from "../types";
import { getMockDb, type Actor, type MockDb } from "./db";
import { createAgenda } from "./agenda";
import { createBasket } from "./basket";
import { createDigest } from "./digest";
import { createAlertsMore } from "./alerts-more";
import { createComfort } from "./comfort";
import { createEnterprise } from "./enterprise";
import { createInsight } from "./insight";
import { createReading } from "./reading";
import { createCtx, parse, userActor } from "./guard";
import { commissionFor } from "./ledger";
import { createCorporate } from "./corporate";
import { createInsights } from "./insights";
import { createLearning } from "./learning";
import { createMarkets } from "./markets";
import { createOpinions } from "./opinions";
import { createImports } from "./imports";
import { createMoney } from "./money";
import { createReports } from "./reports";
import { createSolo } from "./solo";
import { createStatus } from "./status";
import { createTelegram } from "./telegram";
import { executeApproved, startLiveTicker } from "./scenarios";
import * as sel from "./selectors";

/** The backend's kaptan.simulation.run.SUBJECTS with their route (subject_map.v1). */
const SIMULATION_SUBJECTS: ReadonlyArray<readonly [string, string]> = [
  ["Payların Geri Alınmasına İlişkin Bildirim", "E1"],
  ["Pay Geri Alımına İlişkin Bildirim", "E1"],
  ["Geri Alınan Paylara İlişkin Bildirim", "E1"],
  ["Pay Alım Satım Bildirimi", "E2"],
  ["Yeni İş İlişkisi", "E3"],
  ["İhale Süreci / Sonucu", "E3"],
  ["Finansal Rapor", "E4"],
  ["Özel Durum Açıklaması (Genel)", "llm"],
  ["Haber ve Söylentilere İlişkin Açıklama", "llm"],
  ["Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim", "llm"],
];

export interface MockApiOptions {
  /** The signed-in person (default: the mock's one person); null = signed out → 401. */
  user?: Actor | null;
  db?: MockDb;
  latencyMs?: number;
  /** Start the live disclosure ticker (browser only). */
  live?: boolean;
}

/**
 * In-browser mock of the API (SPEC.md §2–3). Signed in = allowed. Every write is appended to the
 * audit chain as `user:<uid>`; the agents and the risk monitor write as `agent:*` / `system:*`.
 */
export function createMockApi(opts: MockApiOptions = {}): KaptanApi {
  const db = opts.db ?? getMockDb();
  const ctx = createCtx(db, opts.user === undefined ? MOCK_USER : opts.user, opts.latencyMs ?? 140);
  if (opts.live !== false) startLiveTicker(db);
  const { ok, now, me } = ctx;

  return {
    mode: "mock",
    ...createEnterprise(ctx),
    ...createSolo(ctx),
    ...createMoney(ctx),
    ...createCorporate(ctx),
    ...createImports(ctx),
    ...createInsights(ctx),
    ...createStatus(ctx),
    ...createTelegram(ctx),
    ...createLearning(ctx),
    ...createComfort(ctx),
    ...createAlertsMore(ctx),
    ...createReports(ctx),
    ...createInsight(ctx),
    ...createReading(ctx),
    ...createAgenda(ctx),
    ...createBasket(ctx),
    ...createDigest(ctx),
    ...createMarkets(ctx),
    ...createOpinions(ctx),

    async me(): Promise<Me> {
      const a = me();
      return ok({ id: a.uid, display_name: a.name });
    },

    async counters(day?: string) {
      me();
      if (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ApiError(422, "validation", "Tarih bekleniyor (YYYY-MM-DD)");
      return ok(day === undefined ? sel.counters(db.snapshot) : sel.countersOn(db.snapshot, day), 60);
    },

    async disclosures(q = {}) {
      me();
      if (q.day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(q.day)) throw new ApiError(422, "validation", "Tarih bekleniyor (YYYY-MM-DD)");
      return ok(sel.disclosuresOn(db.snapshot, q), 80);
    },

    async explain(runId) {
      me();
      const e = sel.explainFor(db.snapshot, runId);
      if (!e) throw new ApiError(404, "not_found", "Koşu bulunamadı.");
      return ok(e, 260);
    },

    // The test double has no agent graph and no model: it lists the subjects but never makes a run up.
    async simulationOptions() {
      me();
      return ok({ subjects: SIMULATION_SUBJECTS.map(([subject, route]) => ({ subject, route })) });
    },

    // No model and no universe here: the readiness line says so instead of pretending the copy could run one.
    async simulationReadiness() {
      me();
      return ok({ model: false, universe_day: null, eligible: 0, warming_up: false, past_disclosures: 0, event_returns: 0, ready: false });
    },

    // The copy has no KAP feed: real notices come only from the live system, so none is made up here.
    async simulationRecent() {
      me();
      throw new ApiError(501, "not_implemented", "Son KAP bildirimleri gerçek arka uçtan gelir: bu test kopyasında KAP akışı yok.");
    },

    async simulate() {
      me();
      throw new ApiError(501, "not_implemented", "Simülasyon gerçek arka uçla çalışır: bu test kopyasında ajanlar ve model yok.");
    },

    async listApprovals(status = "pending") {
      me();
      const cards = sel.approvalCards(db.snapshot).filter((c) => !c.run_id.startsWith("run-hist"));
      return ok(status === "all" ? cards : cards.filter((c) => c.status === status));
    },

    async decideApproval(proposalId, input) {
      const a = me();
      const d = parse(ApprovalDecision, input);
      const card = sel.approvalCards(db.snapshot).find((c) => c.proposal_id === proposalId);
      if (!card) throw new ApiError(404, "not_found", "Öneri bulunamadı.");
      if (card.status !== "pending") throw new ApiError(409, "conflict", "Bu öneri zaten karara bağlandı ya da süresi doldu.");
      if (d.approved_notional_try !== null && d.approved_notional_try > card.final_notional_try) {
        throw new ApiError(422, "grow_not_allowed", "Tutar yalnızca küçültülebilir; büyütme yok.");
      }
      const patch = {
        status: d.decision === "approve" ? ("approved" as const) : ("rejected" as const),
        decided_by: a.uid,
        decided_at: now(),
        decision_comment: d.comment || null,
        approved_notional_try: d.decision === "approve" ? d.approved_notional_try : null,
      };
      db.update((s) => ({ ...s, approvals: { ...s.approvals, [proposalId]: patch } }));
      db.audit(userActor(a), "approval.decided", "trade_proposal", proposalId, { ticker: card.ticker, company: card.company_name, decision: d.decision, note: d.comment.length > 0 }, card.run_id);
      const updated = { ...card, ...patch };
      db.bus.emit("desk", "approval.decided", updated);
      if (patch.status === "approved") executeApproved(db, proposalId);
      return ok(updated, 340);
    },

    async listTickets() {
      me();
      return ok(sel.allTickets(db.snapshot));
    },

    async markTicket(ticketNo, input) {
      const a = me();
      const m = parse(TicketMarkInput, input);
      const ticket = sel.allTickets(db.snapshot).find((t) => t.ticket_no === ticketNo);
      if (!ticket) throw new ApiError(404, "not_found", "İşlem bulunamadı.");
      if (ticket.entry.status !== "awaiting" && ticket.entry.status !== "expired") {
        throw new ApiError(409, "already_marked", "Bu işlem zaten işaretlendi.");
      }
      if (m.mark === "entered") {
        if (m.filled_qty > ticket.qty) throw new ApiError(422, "over_qty", "Gerçekleşen adet, yazılan adetten büyük olamaz.");
        if (ticket.side === "sell") {
          if (m.avg_price < ticket.limit_price) throw new ApiError(422, "under_limit", "Satış fiyatı, en az istediğin fiyatın altında olamaz.");
        } else if (m.avg_price > ticket.limit_price) throw new ApiError(422, "over_limit", "Alış fiyatı, en fazla ödeyeceğin fiyatı aşamaz.");
      }
      // A fill recorded after the order's time is still the person's real fill: the book must match
      // the bank, so it is kept and flagged `late`. Left empty, the commission is estimated and says so.
      const filled = m.mark === "entered";
      const charged = filled ? commissionFor(db.snapshot.book, m.commission_try, m.filled_qty, m.avg_price) : null;
      const entry: TicketEntry = {
        status: m.mark,
        filled_qty: m.mark === "entered" ? m.filled_qty : null,
        avg_price: m.mark === "entered" ? m.avg_price : null,
        filled_at: m.mark === "entered" ? m.filled_at : null,
        note: m.note?.trim() || null,
        marked_at: now(),
        commission_try: charged?.amount ?? 0,
        commission_estimated: charged?.estimated ?? false,
        late: filled && Date.parse(m.filled_at) > Date.parse(ticket.valid_until),
        commission_rate: charged?.rate ?? null,
        commission_rate_own: charged?.own ?? false,
        corrected: false,
      };
      db.update((s) => ({ ...s, ticketMarks: { ...s.ticketMarks, [ticketNo]: entry } }));
      db.audit(userActor(a), `ticket.${m.mark}`, "order_ticket", ticketNo, m.mark === "entered" ? { qty: m.filled_qty, price: m.avg_price, commission_try: entry.commission_try, late: entry.late } : {}, ticket.run_id);
      const updated = { ...ticket, entry };
      db.bus.emit("desk", "ticket", updated);
      return ok(updated);
    },

    async positions() {
      me();
      return ok(sel.positions(db.snapshot));
    },

    async pnl(from, to) {
      me();
      return ok(sel.bookPnl(db.snapshot).filter((p) => (!from || p.d >= from) && (!to || p.d <= to)));
    },

    async riskStatus() {
      me();
      return ok(sel.riskStatus(db.snapshot), 60);
    },
  };
}

