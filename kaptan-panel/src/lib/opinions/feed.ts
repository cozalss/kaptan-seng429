import type { Opinion, OpinionChangeFilter, OpinionSegment } from "@/lib/domain/opinions";

/**
 * The feed's view: sort by date (never by the distance to a target), the "Hepsi / Yükseltilenler / Düşürülenler"
 * filter, the share text box, the opening sentence, and the address that keeps all of it
 * (`?piyasa=abd&degisim=yukselen&ara=krg`). Pure.
 */

export interface FeedQuery {
  market: OpinionSegment;
  change: OpinionChangeFilter;
  text: string;
}

const MAX_TEXT = 40;
const RECENT_DAYS = 30;
const DAY_MS = 86_400_000;

const CHANGE_SLUG: Readonly<Record<OpinionChangeFilter, string>> = { all: "", up: "yukselen", down: "dusen" };

export const MARKET_WORDS: Readonly<Record<OpinionSegment, string>> = { bist: "Borsa İstanbul hisseleri", abd: "ABD hisseleri" };

/** Lower case with Turkish letters folded to plain ones: "MİSAL", "MISAL" and "misal" all read "misal". */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Newest first; a day's rows by code, then by institution. */
export function sortByDate(items: readonly Opinion[]): Opinion[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code) || a.institution.localeCompare(b.institution, "tr"));
}

export function applyFilters(items: readonly Opinion[], q: Pick<FeedQuery, "change" | "text">): Opinion[] {
  const needle = fold(q.text.trim());
  return items.filter((o) => (q.change === "all" || o.change === q.change) && (!needle || fold(o.code).includes(needle) || fold(o.name).includes(needle)));
}

export function changeCounts(items: readonly Opinion[]): Record<OpinionChangeFilter, number> {
  return { all: items.length, up: items.filter((o) => o.change === "up").length, down: items.filter((o) => o.change === "down").length };
}

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

/** "Son 30 günde Borsa İstanbul hisseleri için 4 kurum görüşü geldi: 1 yükseltme, 1 düşürme." */
export function openingSentence(market: OpinionSegment, items: readonly Opinion[], nowMs: number): string {
  const words = MARKET_WORDS[market];
  if (items.length === 0) return `${words} için henüz bir kurum görüşü toplamadım.`;
  const since = ymd.format(new Date(nowMs - RECENT_DAYS * DAY_MS));
  const recent = items.filter((o) => o.date >= since);
  if (recent.length === 0) return `Son ${RECENT_DAYS} günde ${words} için yeni bir kurum görüşü gelmedi.`;
  const { up, down } = changeCounts(recent);
  const head = `Son ${RECENT_DAYS} günde ${words} için ${recent.length} kurum görüşü geldi`;
  if (up === 0 && down === 0) return `${head}; yükseltme ya da düşürme yok.`;
  return `${head}: ${up ? `${up} yükseltme` : "yükseltme yok"}, ${down ? `${down} düşürme` : "düşürme yok"}.`;
}

export function parseFeedQuery(params: URLSearchParams): FeedQuery {
  const slug = params.get("degisim") ?? "";
  const change = (Object.keys(CHANGE_SLUG) as OpinionChangeFilter[]).find((k) => k !== "all" && CHANGE_SLUG[k] === slug) ?? "all";
  return { market: params.get("piyasa") === "abd" ? "abd" : "bist", change, text: (params.get("ara") ?? "").slice(0, MAX_TEXT) };
}

export function feedQueryString(q: FeedQuery): string {
  const p = new URLSearchParams();
  if (q.market !== "bist") p.set("piyasa", q.market);
  if (q.change !== "all") p.set("degisim", CHANGE_SLUG[q.change]);
  const text = q.text.trim().slice(0, MAX_TEXT);
  if (text) p.set("ara", text);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** The page's address: a sub-page of Piyasalar (a static segment, so it wins over `/piyasalar/[segment]`). */
export const OPINIONS_PATH = "/piyasalar/kurumlar";

/** "/piyasalar/kurumlar?piyasa=abd&ara=FRZR": the page, opened on a market and, optionally, one share. */
export function opinionsHref(market: OpinionSegment = "bist", text = ""): string {
  return `${OPINIONS_PATH}${feedQueryString({ market, change: "all", text })}`;
}
