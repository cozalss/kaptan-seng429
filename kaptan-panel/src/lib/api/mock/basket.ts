import type { MonthBasket } from "@/lib/domain/basket";
import { issuer } from "@/mocks/issuers";
import type { KaptanApi } from "../types";
import type { MockCtx } from "./guard";

/**
 * The test double of GET /me/month-basket: a fixed list of the double's fictional issuers (no real company), the
 * dates relative to its clock: bought at the last month's end, next change at this month's end.
 */
const NOW_TEN = ["DMOOT", "KRGCL", "MSLHV", "DMOEN", "TMSPZ", "ORNCM", "KRGTK", "ORNYZ", "KRGMD", "TMSMK"] as const;
const FRESH = new Set(["KRGMD", "TMSMK", "ORNYZ"]);
const LEFT = ["ORNGD", "DMOIN", "TMSSG"] as const;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** The last weekday of the month `offset` months from `at` (the double knows no holidays). */
function lastWeekday(at: Date, offset: number): string {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + offset + 1, 0));
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return ymd(d);
}
const dayBefore = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() - 1);
  while ([0, 6].includes(d.getUTCDay()));
  return ymd(d);
};

export function createBasket(ctx: MockCtx): Pick<KaptanApi, "monthBasket"> {
  return {
    async monthBasket(): Promise<MonthBasket> {
      ctx.me();
      const now = new Date(ctx.now());
      const asOf = lastWeekday(now, -1);
      return ctx.ok(
        {
          strategy: "MLV-N10-L200",
          as_of: asOf,
          signal_day: dayBefore(asOf),
          next_rebalance: lastWeekday(now, 0),
          previous_as_of: lastWeekday(now, -2),
          items: NOW_TEN.map((t) => ({ ticker: t, name: issuer(t).name, weight: 0.1, status: FRESH.has(t) ? "new" : "kept" })),
          left: LEFT.map((t) => ({ ticker: t, name: issuer(t).name })),
          pool_n: 200,
          data_note_tr: null,
        },
        90,
      );
    },
  };
}
