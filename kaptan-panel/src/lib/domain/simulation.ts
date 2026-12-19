import { z } from "zod";
import { IsoDateTime } from "./common";
import { Explain, TraceNode } from "./run";

/**
 * /simulation: a typed-in KAP notice through the real agent graph, nothing recorded (backend kaptan.simulation).
 * POST /simulation/run answers with NDJSON, one event per line, in the order things happened.
 */
export const SimulationSubject = z.object({ subject: z.string(), route: z.string() });
export type SimulationSubject = z.infer<typeof SimulationSubject>;

export const SimulationOptions = z.object({ subjects: z.array(SimulationSubject) });
export type SimulationOptions = z.infer<typeof SimulationOptions>;

/**
 * GET /simulation/readiness: can a simulation reach the models and the rules right now. Facts only: the pre-gate
 * and the rules still decide (an empty universe stops every E3/E4 notice at R03; an empty archive leaves R05 short).
 */
export const SimulationReadiness = z.object({
  model: z.boolean(),
  universe_day: z.string().nullable(),
  eligible: z.number().int().nonnegative(),
  warming_up: z.boolean(),
  past_disclosures: z.number().int().nonnegative(),
  event_returns: z.number().int().nonnegative(),
  ready: z.boolean(),
});
export type SimulationReadiness = z.infer<typeof SimulationReadiness>;

/**
 * GET /simulation/recent: the newest real KAP notices a simulation takes as they are (kaptan.simulation.recent): an
 * agent subject, a company KAPtan knows, a Turkish text of 20–12,000 characters that reads like a notice.
 */
export const RecentNotice = z.object({
  disclosure_index: z.number().int().positive(),
  ticker: z.string(),
  company_name: z.string(),
  subject: z.string(),
  route: z.string(),
  title: z.string(),
  text: z.string(),
  published_at: IsoDateTime,
});
export type RecentNotice = z.infer<typeof RecentNotice>;

export const RecentNotices = z.object({ notices: z.array(RecentNotice) });
export type RecentNotices = z.infer<typeof RecentNotices>;

export interface SimulationInput {
  ticker: string;
  company_name: string;
  subject: string;
  title: string;
  text: string;
}

/** A finished graph node as the graph wrote it (no virtual start time: `at_ms` is the real one). */
export const SimulationStep = TraceNode.omit({ started_at: true });
export type SimulationStep = z.infer<typeof SimulationStep>;

export const SimulationEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("accepted"), at_ms: z.number().int().nonnegative(), run_id: z.string(), received_at: IsoDateTime }),
  /** `at_ms`: wall-clock milliseconds since the server started the run, measured when the node finished. */
  z.object({ type: z.literal("step"), at_ms: z.number().int().nonnegative(), step: SimulationStep }),
  z.object({ type: z.literal("result"), at_ms: z.number().int().nonnegative(), explain: Explain }),
  z.object({ type: z.literal("error"), detail: z.string() }),
]);
export type SimulationEvent = z.infer<typeof SimulationEvent>;
