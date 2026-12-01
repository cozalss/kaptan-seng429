import type { BasketStatus, MonthBasket } from "@/lib/domain/basket";

/** The one honest line under the list (agreed wording; do not soften it). */
export const HONEST_NOTE = "Kanıtlanmış değil: 2025–26'da BIST100'ü geçti ama şanstan ayrılamıyor. Kaybetmeyi göze alabileceğin parayla.";

export const STATUS_WORD: Readonly<Record<BasketStatus | "left", string>> = { new: "Yeni", kept: "Kaldı", left: "Çıktı" };

const longDay = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });

/** "24 Kasım" for a YYYY-MM-DD day. */
export function dayWords(day: string): string {
  return longDay.format(new Date(`${day}T12:00:00Z`));
}

/** "3 yeni, 7 aynı kaldı, 3 çıktı" against last month; null for the first list (nothing to compare with). */
export function changeLine(b: Pick<MonthBasket, "items" | "left" | "previous_as_of">): string | null {
  if (b.previous_as_of === null) return null;
  const fresh = b.items.filter((i) => i.status === "new").length;
  if (fresh === 0 && b.left.length === 0) return "Geçen ayın listesiyle aynı.";
  const kept = b.items.length - fresh;
  return `Geçen aya göre ${fresh} yeni, ${kept} aynı kaldı, ${b.left.length} çıktı.`;
}

/** "Liste 24 Kasım kapanışına göre. Sonraki değişim: 31 Aralık kapanışı." */
export function whenLine(b: Pick<MonthBasket, "as_of" | "next_rebalance">): string | null {
  if (b.as_of === null) return null;
  const next = b.next_rebalance ? ` Sonraki değişim: ${dayWords(b.next_rebalance)} kapanışı.` : "";
  return `Liste ${dayWords(b.as_of)} kapanışına göre.${next}`;
}
