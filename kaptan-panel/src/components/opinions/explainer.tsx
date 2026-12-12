import type { OpinionSegment } from "@/lib/domain/opinions";

/** The words a market's institutions use, each glossed once (research §6.4). */
const LABELS: Readonly<Record<OpinionSegment, ReadonlyArray<readonly [string, string]>>> = {
  bist: [
    ["“AL”", "kurum hissenin fiyatının yükseleceğini düşünüyor."],
    ["“TUT”", "kurum belirgin bir yön beklemiyor."],
    ["“SAT”", "kurum hissenin fiyatının düşeceğini düşünüyor."],
    ["“Endeks üstü getiri”", "kurum bu hissenin borsanın genelinden iyi gideceğini düşünüyor."],
    ["“Endekse paralel”", "kurum bu hissenin borsanın geneliyle benzer gideceğini düşünüyor."],
    ["“Endeks altı getiri”", "kurum bu hissenin borsanın genelinden kötü gideceğini düşünüyor."],
    ["“Ö.Y.”, “G.G.”", "kurum şu an bir görüş bildirmiyor; hedef de vermiyor."],
  ],
  abd: [
    ["“Buy”, “Strong Buy”", "kurum hissenin fiyatının yükseleceğini düşünüyor."],
    ["“Overweight”, “Outperform”", "kurum bu hissenin borsanın genelinden iyi gideceğini düşünüyor."],
    ["“Hold”, “Neutral”, “Equal-Weight”", "kurum belirgin bir yön beklemiyor."],
    ["“Underweight”, “Underperform”", "kurum bu hissenin borsanın genelinden kötü gideceğini düşünüyor."],
    ["“Sell”", "kurum hissenin fiyatının düşeceğini düşünüyor."],
  ],
};

/**
 * "Nasıl okumalı?": what a target is (a forecast, not a promise), what "hedefe uzaklık" measures, the labels in plain
 * words, where the rows come from, and that KAPtan keeps all of this apart from its own suggestions.
 */
export function Explainer({ market }: { market: OpinionSegment }) {
  return (
    <section className="op-explain" aria-labelledby="op-explain-title">
      <h2 id="op-explain-title" className="op-explain-title">
        Nasıl okumalı?
      </h2>
      <dl className="op-terms">
        <div>
          <dt>Hedef fiyat</dt>
          <dd>Kurumun yaklaşık bir yıl içinde beklediği fiyat. Tahmindir, söz değildir.</dd>
        </div>
        <div>
          <dt>Hedefe uzaklık</dt>
          <dd>Bugünkü fiyatın hedefin ne kadar altında ya da üstünde olduğu. Kazanç değildir; hedefler de sık sık değişir.</dd>
        </div>
      </dl>
      <h3 className="op-explain-sub">Kurumların sözcükleri</h3>
      <dl className="op-glossary">
        {LABELS[market].map(([word, meaning]) => (
          <div key={word}>
            <dt>{word}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      <h3 className="op-explain-sub">Kaynaklar</h3>
      <div className="op-explain-notes">
        {market === "bist" ? (
          <p>
            Borsa İstanbul görüşleri İş Yatırım’ın takip listesinden ve hedeffiyat.com.tr’den, ABD görüşleri Yahoo Finance’ten gelir. Her satır kendi kaynağını ve tarihini söyler; kaynakları
            birbirine katıp ortalama çıkarmam.
          </p>
        ) : (
          <p>ABD görüşleri Yahoo Finance’ten gelir. Her satır kendi tarihini ve kaynağını söyler; kaynakları birbirine katıp ortalama çıkarmam.</p>
        )}
        {market === "bist" ? <p>İş Yatırım, bağlı olduğu İş Bankası için görüş vermiyor.</p> : null}
        <p>Bir yıldan eski görüşler soluk yazılır: kurum yenilememiş olabilir.</p>
        <p>KAPtan bu görüşleri kendi önerilerine katmaz; burada yalnızca okursun.</p>
      </div>
    </section>
  );
}
