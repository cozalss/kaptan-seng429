// "Seyir Kuralları" (#olaylar): the ship's articles. Four buy-only event types, each a numbered
// article with its written threshold and holding period, and the filters that can shrink or stop a
// proposal (the appendix). Facts only (KAPTAN-BRIEF.md §0) — no invented thresholds.
//
// index.html prints all of this as static text (it must read with JavaScript off); the markup test
// (components/menu/menu-markup.test.js) keeps the two in step. The rules bench
// (components/rules-bench) reads the numbers from here through rules-check.js.

import { pick } from '../lib/locale.js';

const SIZE_LATER = pick(
  'Sayısal eşik yok: bildirimin kendisi yeter. Büyüklüğünü sonraki adımlar tartar.',
  'No numeric threshold: the disclosure itself is enough. Later steps weigh its size.',
);
const LEAK_EFFECT = pick('Öneri atlanır ya da yarıya indirilir.', 'The proposal is skipped or halved.');

const freezeAll = (items) => Object.freeze(items.map((item) => Object.freeze({ ...item })));

/** Holding periods as [min, max] days (a single day count is [n, n]); the bench reads only these. */
export const EVENT_HOLDS = Object.freeze({
  E1: Object.freeze([20, 40]),
  E2: Object.freeze([20, 60]),
  E3: Object.freeze([5, 5]),
  E4: Object.freeze([5, 10]),
});

/**
 * { id, code, numeral, name, condition, holding, hold, trigger }
 * `holding` is the printed holding period, `hold` the same as [min, max] days (a single day count
 * is [n, n]). `trigger` explains a threshold-free article (E2, E4); null where a number decides.
 */
export const EVENT_ARTICLES = /* @__PURE__ */ freezeAll([
  {
    id: 'e1',
    code: 'E1',
    numeral: 'I',
    name: pick('Pay geri alım', 'Share buyback'),
    condition: pick('Şirket, 10 borsa günü içinde sermayesinin en az %0,25’i kadar kendi payını geri alırsa.', 'If the company buys back its own shares worth at least 0.25% of its capital within 10 trading days.'),
    holding: pick('20–40 gün', '20–40 days'),
    hold: EVENT_HOLDS.E1,
    trigger: null,
  },
  {
    id: 'e2',
    code: 'E2',
    numeral: 'II',
    name: pick('Yönetici ya da ana ortak alımı', 'Director or major-shareholder purchase'),
    condition: pick('Bir yönetici ya da ana ortak, şirketin payını aldığını bildirirse.', 'If a director or major shareholder discloses buying the company’s shares.'),
    holding: pick('20–60 gün', '20–60 days'),
    hold: EVENT_HOLDS.E2,
    trigger: SIZE_LATER,
  },
  {
    id: 'e3',
    code: 'E3',
    numeral: 'III',
    name: pick('Yeni iş ilişkisi ya da ihale', 'New contract or tender'),
    condition: pick('İşin bir yıla düşen tutarı, şirketin yıllık gelirinin en az %10’una ulaşırsa.', 'If the contract’s yearly amount reaches at least 10% of the company’s annual revenue.'),
    holding: pick('5 gün', '5 days'),
    hold: EVENT_HOLDS.E3,
    trigger: null,
  },
  {
    id: 'e4',
    code: 'E4',
    numeral: 'IV',
    name: pick('Finansal sonuç', 'Financial results'),
    condition: pick('Şirket finansal sonuçlarını bildirdiğinde.', 'When the company discloses its financial results.'),
    holding: pick('5–10 gün', '5–10 days'),
    hold: EVENT_HOLDS.E4,
    trigger: SIZE_LATER,
  },
]);

/** The appendix: { id, name, condition, effect, code? } — every filter only removes or shrinks. */
export const EVENT_FILTERS = /* @__PURE__ */ freezeAll([
  { id: 'on-eleme', name: pick('Ön eleme', 'Pre-screen'), condition: pick('Yapay zekâdan önce: işlem görebilirlik, tedbir, izlenen liste.', 'Before the AI: tradability, measures, the watched list.'), effect: pick('Uymayan bildirim elenir.', 'A disclosure that fails is dropped.') },
  { id: 'sizinti', name: pick('Sızıntı filtresi', 'Leak filter'), condition: pick('Son 5 borsa gününde > %8 yükseliş.', 'A rise of > 8% over the last 5 trading days.'), effect: LEAK_EFFECT },
  {
    id: 'risk-kapisi',
    name: pick('Risk kapısı', 'Risk gate'),
    code: 'R01–R16',
    condition: pick('16 kural.', '16 rules.'),
    effect: pick('Bir öneriyi yalnızca küçültür ya da reddeder.', 'Only shrinks or rejects a proposal.'),
  },
  { id: 'islem-riski', name: pick('İşlem başına risk', 'Risk per trade'), condition: pick('Paranın %0,5’i risk; tek payda ≤ %10.', '0.5% of your money at risk; ≤ 10% in one stock.'), effect: pick('Büyüklük sınırlanır.', 'Size is capped.') },
  { id: 'karar-sende', name: pick('Karar sende', 'Your call'), condition: pick('Paran düşse bile.', 'Even if your money falls.'), effect: pick('Otomatik fren yok: ne yapacağına sen karar verirsin.', 'No automatic brake: you decide what to do.') },
]);

/** Ön eleme's three gates, in the order the brief names them. `key` is the screenGates() input. */
export const SCREEN_GATES = freezeAll([
  { key: 'tradable', label: pick('İşlem görebilirlik', 'Tradable') },
  { key: 'noMeasure', label: pick('Tedbir yok', 'No measure') },
  { key: 'inUniverse', label: pick('Listede', 'On the list') },
]);

/** The leak filter as numbers: a rise of more than `risePct` over the last `sessions` sessions. */
export const LEAK_FILTER = Object.freeze({ sessions: 5, risePct: 8 });

/** Shared copy of the bench: said under every instrument, and the one fictional issuer it uses. */
export const BENCH_COPY = Object.freeze({
  result: pick('Öneri adayı → filtreler → senin onayın. Otomatik işlem yok.', 'Proposal candidate → filters → your approval. No automatic trading.'),
  issuer: pick('ÖRNEK ENERJİ A.Ş.', 'SAMPLE ENERGY A.Ş.'),
  leakEffect: LEAK_EFFECT,
});

/** Shared day scale of the tide rulers (every holding period is drawn on the same 0–60 gün). */
export const HOLD_SCALE_DAYS = 60;
