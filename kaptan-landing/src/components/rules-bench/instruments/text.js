// Pure copy for the rule instruments (no DOM). Every sentence the bench prints or announces
// is built here so it can be tested: numbers in tr-TR ("%0,25"), the right possessive suffix
// ("%0,19'u", "%12'si") and never the words "al", "kazandırır" or "garanti". The English page
// gets its own sentence builders (en-US numbers, "0.25%"), not word swaps: every builder takes a
// `lang` that defaults to the page's language.

import { LANG, pickFor } from '../../../lib/locale.js';

const MINUS = '−';

/** The sample issuer printed on every plate. */
export const issuerFor = (lang = LANG) => pickFor(lang, 'ÖRNEK ENERJİ A.Ş.', 'SAMPLE ENERGY A.Ş.');
/** The line under every plate. */
export const resultLineFor = (lang = LANG) =>
  pickFor(
    lang,
    'Öneri adayı → filtreler → senin onayın. Otomatik işlem yok.',
    'Proposal candidate → filters → your approval. No automatic trading.',
  );
/** What the leak filter does to a proposal (never picks one of the two). */
export const leakEffectFor = (lang = LANG) =>
  pickFor(lang, 'atlanır ya da yarıya indirilir', 'is skipped or halved');

export const ISSUER = issuerFor();
export const RESULT_LINE = resultLineFor();
export const LEAK_EFFECT = leakEffectFor();

/** 0.3 → "0,30" (Turkish) / "0.30" (English) with `digits` fixed decimals, or up to `digits` when `trim`. */
export function formatNumber(value, digits = 2, trim = false, lang = LANG) {
  const sep = lang === 'en' ? '.' : ',';
  const abs = Math.abs(value);
  const text = abs.toFixed(digits).replace('.', sep);
  const out = trim && text.includes(sep) ? text.replace(/0+$/, '').replace(/[.,]$/, '') : text;
  return value < 0 && Number(abs.toFixed(digits)) !== 0 ? MINUS + out : out;
}

/** "%0,25" / "−%2,5" (Turkish sets the percent sign first); "0.25%" / "−2.5%" in English. */
export function formatPct(value, digits = 2, trim = false, lang = LANG) {
  const text = formatNumber(value, digits, trim, lang);
  if (lang === 'en') return `${text}%`;
  return text.startsWith(MINUS) ? `${MINUS}%${text.slice(1)}` : `%${text}`;
}

const ONES = ['', 'i', 'si', 'ü', 'ü', 'i', 'sı', 'si', 'i', 'u'];
const TENS = ['', 'u', 'si', 'u', 'ı', 'si', 'ı', 'i', 'i', 'ı'];

/** Possessive suffix after a number as it is read aloud ("otuz bir" → i, "on dokuz" → u). */
export function possessiveSuffix(numberText) {
  const [whole, frac = ''] = numberText.replace(MINUS, '').split(',');
  const spoken = frac && Number(frac) !== 0 ? Number(frac) : Number(whole);
  if (!spoken) return 'ı'; // sıfır
  if (spoken % 10) return ONES[spoken % 10];
  if (Math.floor(spoken / 10) % 10) return TENS[Math.floor(spoken / 10) % 10];
  return spoken % 1000 ? 'ü' : 'i'; // yüz / bin
}

/** "%0,19'u", "%12'si"; English has no suffix ("0.19%"). */
export function pctWithSuffix(value, digits = 2, trim = false, lang = LANG) {
  const text = formatPct(value, digits, trim, lang);
  if (lang === 'en') return text;
  return `${text}'${possessiveSuffix(formatNumber(value, digits, trim, 'tr'))}`;
}

function copyTr() {
  const E1_PCT = (v) => pctWithSuffix(v, 2, false, 'tr');
  const E3_PCT = (v) => pctWithSuffix(v, 1, true, 'tr');
  const WHOLE_PCT = (v) => formatPct(v, 1, true, 'tr');
  const effect = leakEffectFor('tr');
  return {
    E1: {
      valuetext: (v, fired) => `sermayenin ${E1_PCT(v)}, ${fired ? 'eşiğe ulaşıyor' : 'eşiğin altında'}`,
      state: (v, fired) =>
        fired
          ? `E1 tutar: 10 borsa gününde geri alım sermayenin ${E1_PCT(v)}, eşik %0,25. Öneri adayı doğar.`
          : `E1 tutmaz: 10 borsa gününde geri alım sermayenin ${E1_PCT(v)}, eşik %0,25. Öneri yok.`,
    },
    E3: {
      valuetext: (v, fired) => `yıllık gelirin ${E3_PCT(v)}, ${fired ? 'eşiğe ulaşıyor' : 'eşiğin altında'}`,
      state: (v, fired) =>
        fired
          ? `E3 tutar: işin bir yıla düşen tutarı yıllık gelirin ${E3_PCT(v)}, eşik %10. Öneri adayı doğar.`
          : `E3 tutmaz: işin bir yıla düşen tutarı yıllık gelirin ${E3_PCT(v)}, eşik %10. Öneri yok.`,
    },
    E2: {
      state: (on) =>
        on
          ? 'E2 tutar: yönetici ya da ana ortak alımı bildirildi. Öneri adayı doğar; büyüklüğünü sonraki adımlar tartar.'
          : 'E2 tutmaz: alım bildirimi yok. Öneri yok.',
    },
    E4: {
      state: (on) =>
        on
          ? 'E4 tutar: finansal sonuç açıklandı. Öneri adayı doğar; büyüklüğünü sonraki adımlar tartar.'
          : 'E4 tutmaz: finansal sonuç açıklanmadı. Öneri yok.',
    },
    leak: {
      valuetext: (v, fired) => `son 5 borsa gününde yükseliş ${WHOLE_PCT(v)}, ${fired ? 'eşiği aşıyor' : 'eşiği aşmıyor'}`,
      state: (v, fired) =>
        fired
          ? `Sızıntı filtresi devrede: son 5 borsa gününde yükseliş ${WHOLE_PCT(v)}, eşik %8. Öneri ${effect}.`
          : `Sızıntı filtresi geçer: son 5 borsa gününde yükseliş ${WHOLE_PCT(v)}, eşik %8. Öneri küçülmez.`,
    },
  };
}

function copyEn() {
  const E1_PCT = (v) => formatPct(v, 2, false, 'en');
  const E3_PCT = (v) => formatPct(v, 1, true, 'en');
  const WHOLE_PCT = (v) => formatPct(v, 1, true, 'en');
  const effect = leakEffectFor('en');
  const reach = (fired) => (fired ? 'reaches the threshold' : 'under the threshold');
  return {
    E1: {
      valuetext: (v, fired) => `${E1_PCT(v)} of share capital, ${reach(fired)}`,
      state: (v, fired) =>
        fired
          ? `E1 holds: buybacks over 10 trading days come to ${E1_PCT(v)} of share capital, threshold 0.25%. A proposal candidate is born.`
          : `E1 does not hold: buybacks over 10 trading days come to ${E1_PCT(v)} of share capital, threshold 0.25%. No proposal.`,
    },
    E3: {
      valuetext: (v, fired) => `${E3_PCT(v)} of yearly revenue, ${reach(fired)}`,
      state: (v, fired) =>
        fired
          ? `E3 holds: the contract's value for one year is ${E3_PCT(v)} of yearly revenue, threshold 10%. A proposal candidate is born.`
          : `E3 does not hold: the contract's value for one year is ${E3_PCT(v)} of yearly revenue, threshold 10%. No proposal.`,
    },
    E2: {
      state: (on) =>
        on
          ? 'E2 holds: a director or major-shareholder purchase was disclosed. A proposal candidate is born; the next steps weigh its size.'
          : 'E2 does not hold: no purchase disclosure. No proposal.',
    },
    E4: {
      state: (on) =>
        on
          ? 'E4 holds: financial results were announced. A proposal candidate is born; the next steps weigh its size.'
          : 'E4 does not hold: no financial results announced. No proposal.',
    },
    leak: {
      valuetext: (v, fired) =>
        `rise over the last 5 trading days ${WHOLE_PCT(v)}, ${fired ? 'over the threshold' : 'not over the threshold'}`,
      state: (v, fired) =>
        fired
          ? `Leak filter acts: the rise over the last 5 trading days is ${WHOLE_PCT(v)}, threshold 8%. The proposal ${effect}.`
          : `Leak filter passes: the rise over the last 5 trading days is ${WHOLE_PCT(v)}, threshold 8%. The proposal keeps its size.`,
    },
  };
}

/** Sentences per rule: `state` is the live/visible sentence, `valuetext` the slider's aria-valuetext. */
export const copyFor = (lang = LANG) => (lang === 'en' ? copyEn() : copyTr());
export const COPY = copyFor();

/** Short visible verdicts [not fired, fired]; the full sentence goes to the live region / onChange. */
export function shortFor(lang = LANG) {
  if (lang === 'en') {
    return {
      E1: ['E1 does not hold: no proposal.', 'E1 holds: a proposal candidate.'],
      E2: ['E2 does not hold: no disclosure.', 'E2 holds: a proposal candidate.'],
      E3: ['E3 does not hold: no proposal.', 'E3 holds: a proposal candidate.'],
      E4: ['E4 does not hold: no results.', 'E4 holds: a proposal candidate.'],
      leak: ['Filter passes: full size.', `Leak: proposal ${leakEffectFor('en')}.`],
    };
  }
  return {
    E1: ['E1 tutmaz: öneri yok.', 'E1 tutar: öneri adayı doğar.'],
    E2: ['E2 tutmaz: bildirim yok.', 'E2 tutar: öneri adayı doğar.'],
    E3: ['E3 tutmaz: öneri yok.', 'E3 tutar: öneri adayı doğar.'],
    E4: ['E4 tutmaz: açıklama yok.', 'E4 tutar: öneri adayı doğar.'],
    leak: ['Filtre geçer: öneri küçülmez.', `Sızıntı: öneri ${leakEffectFor('tr')}.`],
  };
}
export const SHORT = shortFor();

/** The three pre-screen gates: `name` labels the drawing, `on`/`off` the toggle. */
export function gatesFor(lang = LANG) {
  if (lang === 'en') {
    return [
      { key: 'tradable', name: 'Tradability', on: 'Tradable', off: 'Not tradable' },
      { key: 'noMeasure', name: 'Measures', on: 'No measures', off: 'Under measures' },
      { key: 'inUniverse', name: 'List', on: 'On the list', off: 'Off the list' },
    ];
  }
  return [
    { key: 'tradable', name: 'İşlem görebilirlik', on: 'İşlem görebilir', off: 'İşlem göremez' },
    { key: 'noMeasure', name: 'Tedbir', on: 'Tedbir yok', off: 'Tedbir var' },
    { key: 'inUniverse', name: 'Liste', on: 'Listede', off: 'Liste dışında' },
  ];
}
export const GATES = gatesFor();

/** Joins Turkish list items: "a", "a ve b", "a, b ve c". */
export function joinTr(items) {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ve ${items[items.length - 1]}`;
}

/** Joins English list items: "a", "a and b", "a, b and c". */
export function joinEn(items) {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The failed gates' names, lower-cased for the middle of a sentence. */
function shutNames(failed, lang) {
  const tag = lang === 'en' ? 'en-US' : 'tr-TR';
  const gates = gatesFor(lang);
  return failed.map((key) => (gates.find((g) => g.key === key) || { name: key }).name.toLocaleLowerCase(tag));
}

/** Short visible screen verdict. */
export function screenShort(failed, lang = LANG) {
  if (lang === 'en') {
    if (!failed.length) return 'Three gates open: the disclosure reaches the AI.';
    const names = shutNames(failed, 'en');
    const text = `${joinEn(names)} ${names.length > 1 ? 'gates' : 'gate'} shut: the disclosure is dropped.`;
    return text.charAt(0).toLocaleUpperCase('en-US') + text.slice(1);
  }
  if (!failed.length) return 'Üç kapı açık: bildirim yapay zekâya ulaşır.';
  const names = shutNames(failed, 'tr');
  const text = `${joinTr(names)} ${names.length > 1 ? 'kapıları' : 'kapısı'} kapalı: bildirim elenir.`;
  return text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1);
}

/** Screen sentence from the list of failed gate keys. */
export function screenSentence(failed, lang = LANG) {
  if (lang === 'en') {
    if (!failed.length) return 'Pre-screen passes: all three gates are open, the disclosure reaches the AI.';
    const names = shutNames(failed, 'en');
    const noun = names.length > 1 ? 'gates are' : 'gate is';
    return `Pre-screen: the ${joinEn(names)} ${noun} shut. The disclosure is dropped before it reaches the AI.`;
  }
  if (!failed.length) return 'Ön eleme geçer: üç kapı da açık, bildirim yapay zekâya ulaşır.';
  const names = shutNames(failed, 'tr');
  const noun = names.length > 1 ? 'kapıları' : 'kapısı';
  return `Ön eleme: ${joinTr(names)} ${noun} kapalı. Bildirim yapay zekâya ulaşmadan elenir.`;
}
