/** Room left at each end of the ruler, in percent of its width. */
const MARGIN = 5;

/**
 * Where the lowest, middle and highest targets and today's price sit on one ruler, in percent from its left end.
 * The ruler spans the targets, stretched to today's price when that lies outside them. Null when there is no span.
 */
export function rangeMarks(
  low: number | null,
  mid: number | null,
  high: number | null,
  price: number | null,
): { low: number; mid: number | null; high: number; today: number | null } | null {
  if (low === null || high === null || !(high > low)) return null;
  const from = Math.min(low, price ?? low);
  const to = Math.max(high, price ?? high);
  const at = (v: number) => MARGIN + ((v - from) / (to - from)) * (100 - 2 * MARGIN);
  return { low: at(low), mid: mid === null ? null : at(mid), high: at(high), today: price === null ? null : at(price) };
}
