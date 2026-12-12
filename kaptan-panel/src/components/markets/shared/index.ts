/**
 * Piyasalar's shared, read-only pieces (the list and the detail page both use them). Props are plain values:
 * - `MonogramDisc({segment, code})`: the instrument's disc (no logos).
 * - `ChangePill({pct})`: "+%1,05" chip in gain/loss ink; pct in percent points; sr text in words.
 * - `PriceText({quote, tick?, detail?})`: the price as text with the 900 ms tint on a new tick (`{n, dir}`).
 * - `PriceFlow({quote, detail?})`: the same price with rolling digits (small counts only).
 * - `MarketTime({phase, asOf, live?, prefix?})`: "● Açık · 14:05" / "Kapalı · Cuma 18:10".
 * - `MarketStar({segment, code, watched, onChange?, variant?: "icon" | "full", announce?})`: optimistic star.
 * - `KaptanMark({marks})` (the highest one), `KaptanMarks({marks})` (all, as chips), `marksOf(marks)`.
 * - `TedbirBadges({badges, max?})`: active measures in the API's words.
 * - `MarketSpark({values, waterline, last?})`: the day's line against yesterday's close.
 * - `MarketRow(...)`: one row of a market table (role="row").
 */
export { ChangePill, KaptanMark, KaptanMarks, marksOf, MonogramDisc, NoPrice, TedbirBadges } from "./bits";
export { MarketRow, type MarketRowProps } from "./market-row";
export { MarketSpark } from "./market-spark";
export { MarketTime } from "./market-time";
export { PriceFlow, PriceText, type PriceTick } from "./price";
export { MarketStar, type MarketStarProps } from "./star-button";
