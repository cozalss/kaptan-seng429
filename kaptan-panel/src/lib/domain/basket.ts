import { z } from "zod";
import { IsoDate, Ticker } from "./common";

/**
 * The monthly model basket (GET /me/month-basket): this month's 10 stocks of the frozen "momentum + calm" rule
 * (docs/proje/faktor-stratejileri.md, MLV-N10-L200), equal weight, each new or kept against last month's list,
 * and the ones that left. Mirrored in backend/src/kaptan/domain/schemas/basket.py. No money amounts.
 */
export const BasketStatus = z.enum(["new", "kept"]);
export type BasketStatus = z.infer<typeof BasketStatus>;

export const BasketItem = z.object({
  ticker: Ticker,
  name: z.string(),
  /** Share of the basket, 0.1 for each of the ten. */
  weight: z.number(),
  /** "new" = not in last month's list, "kept" = it was. */
  status: BasketStatus,
});
export type BasketItem = z.infer<typeof BasketItem>;

export const BasketLeft = z.object({ ticker: Ticker, name: z.string() });
export type BasketLeft = z.infer<typeof BasketLeft>;

export const MonthBasket = z.object({
  /** The frozen rule's id, "MLV-N10-L200". */
  strategy: z.string(),
  /** The rebalance day: the list is bought at this day's close. null = no list (see data_note_tr). */
  as_of: IsoDate.nullable(),
  /** The session whose close the signal used (the one before as_of). */
  signal_day: IsoDate.nullable(),
  /** The last session of this month, when the list changes next. */
  next_rebalance: IsoDate.nullable(),
  /** Last month's rebalance day (what new / kept / left compare against); null = no earlier list. */
  previous_as_of: IsoDate.nullable(),
  items: z.array(BasketItem),
  left: z.array(BasketLeft),
  /** How many liquid stocks the ten were chosen from. */
  pool_n: z.number().int(),
  /** A plain warning (thin data) or why there is no list; null when all is well. */
  data_note_tr: z.string().nullable(),
});
export type MonthBasket = z.infer<typeof MonthBasket>;
