// The eight agents shown in the pinned "Bölüm 2 · Tayfa" strip and the agent modal, in pipeline
// order: six LLM agents read and collect evidence, two deterministic stages decide. Facts only
// (KAPTAN-BRIEF.md §0) — no invented metrics. `image` is the base of the generated `ajan-N` set.

import { pick } from '../lib/locale.js';

// Sentence case (never tracked caps): the card folio reads "4 / 8 · Yapay zekâ".
export const AGENT_KIND = Object.freeze({ llm: pick('Yapay zekâ', 'AI'), rule: pick('Yazılı kural', 'Written rule') });

const AGENT_LIST = [
  {
    id: 'siniflandirici',
    kind: 'llm',
    name: pick('Sınıflandırıcı', 'Classifier'),
    meta: pick('Girdi: bildirim · Çıktı: E1–E4 / filtre / diğer', 'In: disclosure · Out: E1–E4 / filter / other'),
    description:
      pick(
        'Her bildirimin türünü bulur: pay geri alımı, yönetici ya da ana ortak alımı, yeni iş ilişkisi, finansal sonuç — ya da hiçbiri. 200 kilitli test bildirimiyle ölçülür; hedef macro-F1 ≥ 0,85 (1,00 kusursuz demek).',
        'Finds the type of every disclosure: share buyback, director or major-shareholder purchase, new contract, financial results — or none of these. Measured on 200 locked test disclosures; the target is macro-F1 ≥ 0.85 (1.00 means perfect).',
      ),
    notDoes: pick('Al ya da sat demez; yalnızca etiketler.', 'Never says buy or sell; it only labels.'),
  },
  {
    id: 'okuyucu',
    kind: 'llm',
    name: pick('Okuyucu', 'Reader'),
    meta: pick('Girdi: bildirim metni · Çıktı: tutar, karşı taraf, süre', 'In: disclosure text · Out: amount, counterparty, term'),
    description:
      pick(
        'Bildirimin uzun metnini üç kısa alana çevirir: tutar, karşı taraf, süre. Kural motorunun ihtiyaç duyduğu her değer buradan gelir.',
        'Turns the long text of a disclosure into three short fields: amount, counterparty, term. Every value the rule engine needs comes from here.',
      ),
    notDoes: pick('Oran hesaplamaz; hesabı ayrı bir kod adımı yapar.', 'Computes no ratios; a separate code step does the math.'),
  },
  {
    id: 'onemlilik',
    kind: 'llm',
    name: pick('Önemlilik', 'Materiality'),
    meta: pick('Girdi: şirket · Çıktı: finansal rakamlar, piyasa değeri', 'In: company · Out: financials, market value'),
    description:
      pick(
        'Bildirimdeki tutarın şirket için ne kadar büyük olduğunu tartmak üzere şirketin finansal rakamlarını ve piyasa değerini getirir. Oranları ayrı bir kod adımı hesaplar; örneğin E3’te işin bir yıla düşen tutarının yıllık gelire oranı.',
        'Fetches the company’s financials and market value, to weigh how large the disclosed amount is for that company. A separate code step computes the ratios; for E3, for example, the contract’s yearly amount against annual revenue.',
      ),
    notDoes: pick('Eşiğe kendisi karar vermez.', 'Never decides the threshold itself.'),
  },
  {
    id: 'kanit',
    kind: 'llm',
    name: pick('Kanıt', 'Evidence'),
    meta: pick('Girdi: olay · Çıktı: benzer geçmiş olaylar', 'In: event · Out: similar past events'),
    description:
      pick(
        'Olay hafızasından benzer geçmiş olayları seçer — o olayların sonraki getirilerini görmeden. Seçilen olayların istatistiğini kod hesaplar; seçim, sonuca bakılarak yapılamaz.',
        'Picks similar past events from the event memory — without seeing what those events returned afterwards. Code computes the statistics of the picked events; the choice cannot be made by looking at the outcome.',
      ),
    notDoes: pick('Getiri görmez, istatistik hesaplamaz.', 'Sees no returns, computes no statistics.'),
  },
  {
    id: 'supheci',
    kind: 'llm',
    name: pick('Şüpheci', 'Skeptic'),
    meta: pick('Girdi: taslak öneri · Çıktı: küçült / veto', 'In: draft proposal · Out: shrink / veto'),
    description:
      pick(
        'Önerideki açıkları arar: bildirimden önce fiyata yansımış bir sızıntı, abartılı bir dil. Bir açık bulduğunda önerinin büyüklüğünü küçültür ya da öneriyi veto eder.',
        'Looks for holes in the proposal: a leak that reached the price before the disclosure, overstated language. When it finds one, it shrinks the proposal or vetoes it.',
      ),
    notDoes: pick('Bir öneriyi büyütemez.', 'Cannot enlarge a proposal.'),
  },
  {
    id: 'uyum',
    kind: 'llm',
    name: pick('Uyum', 'Compliance'),
    meta: pick('Girdi: bildirim, şirket · Çıktı: tedbir ve gizli talimat bayrağı', 'In: disclosure, company · Out: measure and hidden-instruction flag'),
    description:
      pick(
        'SPK (Sermaye Piyasası Kurulu) tedbirlerine bakar; bildirim metnine gizlenip yapay zekâyı kandırmaya çalışan talimatları yakalar. Ölçüt açık: kötü niyetli bir bildirimden çıkan emir sayısı 0.',
        'Checks SPK (Capital Markets Board of Turkey) measures; catches instructions hidden in a disclosure’s text to trick the AI. The test is plain: orders produced from a malicious disclosure: 0.',
      ),
    notDoes: pick('Kural esnetmez; şüphede öneriyi durdurur.', 'Never bends a rule; in doubt, it stops the proposal.'),
  },
  {
    id: 'kural-motoru',
    kind: 'rule',
    name: pick('Kural Motoru', 'Rule Engine'),
    meta: pick('Girdi: düzenlenmiş kanıt · Çıktı: E1–E4 kararı', 'In: ordered evidence · Out: E1–E4 decision'),
    description:
      pick(
        'E1–E4 kurallarını yazılı eşiklerle uygular; örneğin E1 için 10 borsa gününde sermayenin en az %0,25’i. Aynı girdi her zaman aynı kararı verir.',
        'Applies the E1–E4 rules with written thresholds; for E1, for example, at least 0.25% of share capital within 10 trading days. The same input always gives the same decision.',
      ),
    notDoes: pick('Yorum yapmaz, yapay zekâya sormaz.', 'Never interprets, never asks the AI.'),
  },
  {
    id: 'risk-kapisi',
    kind: 'rule',
    name: pick('Risk Kapısı', 'Risk Gate'),
    meta: pick('Girdi: öneri · Çıktı: aynen / küçült / reddet', 'In: proposal · Out: as is / shrink / reject'),
    description:
      pick(
        'Her öneriyi 16 kuraldan (R01–R16) geçirir: bir işlemde paranın en çok %0,5’i riske girer, tek bir payda en çok %10’u durur. Otomatik fren yoktur: paran düşse bile ne yapacağına sen karar verirsin.',
        'Runs every proposal through 16 rules (R01–R16): at most 0.5% of your money is at risk in one trade, at most 10% sits in a single stock. There is no automatic brake: even if your money falls, you decide what to do.',
      ),
    notDoes: pick('Bir öneriyi asla büyütmez; elindeki payları satmaz.', 'Never enlarges a proposal; never sells the shares you hold.'),
  },
];

/** "Yapay zekâ · 01" / "Yazılı kural · 07" — the agent's kind and place in the pipeline. */
export function agentCategory(kind, index) {
  const label = AGENT_KIND[kind];
  if (!label) throw new RangeError(`agentCategory: unknown kind "${kind}"`);
  if (!Number.isInteger(index) || index < 0) throw new RangeError('agentCategory: index must be an integer ≥ 0');
  return `${label} · ${String(index + 1).padStart(2, '0')}`;
}

export const AGENTS = Object.freeze(
  AGENT_LIST.map((agent, index) =>
    Object.freeze({
      ...agent,
      number: String(index + 1).padStart(2, '0'),
      kindLabel: AGENT_KIND[agent.kind],
      category: agentCategory(agent.kind, index),
      image: `/images/ajan-${index + 1}.jpg`,
    }),
  ),
);

/** @returns {typeof AGENTS[number] | null} */
export function findAgent(id, agents = AGENTS) {
  return agents.find((agent) => agent.id === id) ?? null;
}
