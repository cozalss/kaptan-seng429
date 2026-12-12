import { MARKET_CODE_RE, MarketSegment, type ChartPoint, type ChartRange, type MarketListSegment, type MarketQuote } from "@/lib/domain/markets";
import { fmtDate, fmtFigurePct } from "@/lib/format";
import { displayName, fmtQuotePrice, priceParts } from "@/lib/markets/format";
import { closedWaitMs } from "@/lib/markets/poll";
import { venueOf } from "@/lib/markets/time";

/**
 * The detail page's words: where an instrument lives, the page's one sentence, which day a change is about, which
 * range the page opens on, why a chart has nothing to draw, and how often the price is asked again. Pure.
 */

type Where = Pick<MarketQuote, "segment" | "code">;

/** `/piyasalar/[segment]/[kod]`: a market the API knows and a code of its shape; anything else is "not found". */
export function parseMarketParams(segment: string, kod: string): { segment: MarketSegment; code: string } | null {
  const seg = MarketSegment.safeParse(segment);
  if (!seg.success) return null;
  let code: string;
  try {
    code = decodeURIComponent(kod).toUpperCase();
  } catch {
    return null;
  }
  return MARKET_CODE_RE.test(code) ? { segment: seg.data, code } : null;
}

/**
 * One formatter for every price and amount of an instrument's page: the decimals its current price is printed with
 * (2, a rate's 4, a tiny coin's more) and its unit, so a change of 0,39 $ is not printed as "0,3900 $" and the chart's
 * scale reads like the price above it.
 */
export function priceFormatOf(q: Pick<MarketQuote, "segment" | "code" | "currency" | "price">): (v: number) => string {
  const parts = priceParts({ ...q, price: q.price ?? 1 }, true);
  const digits = parts?.digits ?? 2;
  const suffix = parts?.suffix ?? "";
  const f = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (v) => `${f.format(v)}${suffix}`;
}

/** The list tab an instrument belongs to (an index sits at the top of its shares' tab). */
export function listSegmentOf(q: Where): Exclude<MarketListSegment, "izlediklerim"> {
  return venueOf(q);
}

export const SEGMENT_TAB: Readonly<Record<Exclude<MarketListSegment, "izlediklerim">, string>> = {
  bist: "BIST",
  abd: "ABD",
  kripto: "Kripto",
  doviz: "Döviz & altın",
};

const isGold = (q: Where) => q.segment === "doviz" && (q.code === "ALTIN" || q.code === "ONS");

/** "Borsa İstanbul", "ABD borsası", "Kripto", "Döviz", "Altın", "Borsa İstanbul endeksi". */
export function marketName(q: Where): string {
  switch (q.segment) {
    case "bist":
      return "Borsa İstanbul";
    case "abd":
      return "ABD borsası";
    case "kripto":
      return "Kripto";
    case "doviz":
      return isGold(q) ? "Altın" : "Döviz";
    case "endeks":
      return venueOf(q) === "bist" ? "Borsa İstanbul endeksi" : "ABD endeksi";
  }
}

const DAY = 86_400_000;
const OFFSET = 3 * 3_600_000;
/** A US close at 00:00–05:59 Istanbul time belongs to the evening before. */
const NIGHT_ENDS = 6 * 3_600_000;
const WEEK = 7;
const WEEKDAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"] as const;

const dayNo = (ms: number) => Math.floor((ms + OFFSET) / DAY);

/** The day a price belongs to, plain ("cuma günü") and as an object ("cuma gününü … bitirdi"). */
export function dayWord(asOf: string, nowMs: number): { plain: string; acc: string } {
  const at = Date.parse(asOf);
  const local = (at + OFFSET) % DAY;
  const day = dayNo(at) - (local < NIGHT_ENDS ? 1 : 0);
  const ago = dayNo(nowMs) - day;
  if (ago <= 0) return { plain: "bugün", acc: "bugünü" };
  if (ago === 1) return { plain: "dün", acc: "dünü" };
  if (ago < WEEK) {
    const name = WEEKDAYS[new Date(day * DAY).getUTCDay()] ?? "";
    return { plain: `${name} günü`, acc: `${name} gününü` };
  }
  const date = fmtDate(new Date(day * DAY + 12 * 3_600_000).toISOString()).replace(/ \d{4}$/, "");
  return { plain: date, acc: `${date} gününü` };
}

const trading = (q: Pick<MarketQuote, "market_state">) => q.market_state === "open" || q.market_state === "always";

/** The page's one sentence: "Koru Çelik bugün %1,1 yukarıda.", "… cuma gününü %0,84 aşağıda bitirdi." */
export function detailSentence(q: MarketQuote, nowMs: number): string {
  const name = displayName(q.name);
  if (q.price === null) return `${name} için şu an bir fiyat yok.`;
  const pct = q.change_pct;
  if (pct === null) return `${name} şu an ${fmtQuotePrice(q)}.`;
  const flat = Math.round(Math.abs(pct) * 100) === 0;
  const amount = `${fmtFigurePct(Math.abs(pct) / 100)} ${pct > 0 ? "yukarıda" : "aşağıda"}`;
  if (q.market_state === "always") return flat ? `${name} son 24 saatte aynı yerde.` : `${name} son 24 saatte ${amount}.`;
  if (q.market_state === "open") return flat ? `${name} bugün dünle aynı yerde.` : `${name} bugün ${amount}.`;
  const day = q.as_of ? dayWord(q.as_of, nowMs).acc : "son günü";
  return flat ? `${name} ${day} değişmeden bitirdi.` : `${name} ${day} ${amount} bitirdi.`;
}

/** The word after the change under the big price: "bugün", "son 24 saatte", "cuma günü". */
export function quoteChangeWord(q: Pick<MarketQuote, "market_state" | "as_of">, nowMs: number): string {
  if (q.market_state === "always") return "son 24 saatte";
  if (q.market_state === "open") return "bugün";
  return q.as_of ? dayWord(q.as_of, nowMs).plain : "son kapanışta";
}

/** 1G while the market trades (or traded today); a closed weekend's 1G would be a stale day, so 1A then. */
export function defaultRange(q: Pick<MarketQuote, "market_state" | "as_of">, nowMs: number): ChartRange {
  if (trading(q) || q.market_state === "post") return "1g";
  return q.as_of && dayWord(q.as_of, nowMs).plain === "bugün" ? "1g" : "1a";
}

/** Why the chart has nothing to draw. */
export function emptyLineText(range: ChartRange, q: Pick<MarketQuote, "price"> | undefined): string {
  if (q && q.price === null) return "Kayıtlı bir fiyat olmadığı için çizecek bir şey yok.";
  if (range === "1g") return "Bugünün çizgisi henüz yok; işlem başlayınca burada çizilir.";
  return "Bu dönem için çizecek kadar fiyat yok.";
}

const RANGE_DAYS: Readonly<Partial<Record<ChartRange, number>>> = { "1a": 30, "3a": 91, "1y": 365, "5y": 1826 };
/** A line that covers less than this share of its range starts late (a young listing). */
const SHORT_SHARE = 0.8;

/** "Çizgi 4 Mart 2025 tarihinde başlıyor; …" when the line covers clearly less than its range. */
export function historyNote(range: ChartRange, points: readonly ChartPoint[]): string | null {
  const days = RANGE_DAYS[range];
  const first = points[0];
  const last = points.at(-1);
  if (!days || !first || !last) return null;
  const covered = (Date.parse(last.t) - Date.parse(first.t)) / DAY;
  if (covered >= days * SHORT_SHARE) return null;
  return `Çizgi ${fmtDate(first.t)} tarihinde başlıyor; daha eski fiyatı elimde yok.`;
}

const EVERY_MS: Readonly<Record<ReturnType<typeof venueOf>, number>> = { kripto: 5_000, abd: 15_000, doviz: 15_000, bist: 30_000 };
const CLOSED_MS = 300_000;

/**
 * The quote's polling pace: the market's own while it trades (crypto always does), every 5 minutes otherwise; with
 * `nowMs`, a closed market's wait is cut short so its known opening is picked up within a minute (`closedWaitMs`).
 */
export function pollEveryMs(q: Pick<MarketQuote, "segment" | "code" | "market_state"> | undefined, nowMs?: number): number {
  if (!q) return EVERY_MS.bist;
  if (!trading(q)) return nowMs === undefined ? CLOSED_MS : closedWaitMs([venueOf(q)], nowMs);
  return EVERY_MS[venueOf(q)];
}
