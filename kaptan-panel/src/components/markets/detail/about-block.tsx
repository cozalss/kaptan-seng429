import type { MarketQuote } from "@/lib/domain/markets";
import { displayName } from "@/lib/markets/format";
import { venueOf } from "@/lib/markets/time";
import { marketName } from "./detail-words";

/**
 * "Hakkında" for everything that is not a BIST share: only what the data says (its name, code, where it trades, the
 * unit of its price, its sector when known) and one plain sentence of what kind of thing it is. No borrowed company
 * blurb, no invented text; and it says plainly that KAPtan reads KAP for Borsa İstanbul companies only.
 */
export function aboutLead(q: Pick<MarketQuote, "segment" | "code" | "currency">): string {
  if (q.segment === "endeks") return "Bir endeks, içindeki hisselerin fiyatlarından hesaplanan tek bir sayıdır; puanla ölçülür.";
  if (q.segment === "kripto") return "Kripto paralar hafta sonu dahil her an alınıp satılır; fiyatını dolarla yazıyorum.";
  if (q.segment === "abd") return "ABD borsasında işlem gören bir şirket; fiyatını dolarla yazıyorum.";
  if (q.code === "ALTIN") return "Bir gram altının Türk lirası fiyatı.";
  if (q.code === "ONS") return "Bir ons (31,1 gram) altının dolar fiyatı.";
  return "Bir döviz kuru: bu paranın bir biriminin kaç Türk lirası ettiği.";
}

export function kaptanNote(q: Pick<MarketQuote, "segment" | "code">): string {
  if (q.segment === "endeks" && venueOf(q) === "bist") return "KAPtan duyuruları şirket şirket okur; bir endeks için öneri çıkarmaz.";
  return "KAPtan yalnızca Borsa İstanbul şirketlerinin KAP duyurularını okur; burada yalnızca fiyatı izliyorsun.";
}

function unitOf(q: Pick<MarketQuote, "segment" | "currency">): string {
  if (q.segment === "endeks") return "Puan";
  return q.currency === "USD" ? "ABD doları" : "Türk lirası";
}

export function AboutBlock({ q }: { q: MarketQuote }) {
  const facts: Array<[string, string]> = [
    ["Adı", displayName(q.name)],
    ["Kodu", q.code],
    ["İşlem gördüğü yer", marketName(q)],
    ["Fiyatın birimi", unitOf(q)],
  ];
  if (q.sector) facts.push(["Sektörü", q.sector]);
  if (q.market_state === "always") facts.push(["Ne zaman işlem görür", "Her gün, 24 saat"]);
  return (
    <section className="md-side-sec" aria-labelledby="md-about">
      <h2 id="md-about" className="md-side-title">
        Hakkında
      </h2>
      <p className="md-about-lead">{aboutLead(q)}</p>
      <dl className="md-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="md-quiet">{kaptanNote(q)}</p>
    </section>
  );
}
