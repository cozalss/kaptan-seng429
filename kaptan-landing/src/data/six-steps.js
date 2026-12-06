// The "Altı adımda" drawer: one disclosure's way through KAPtan, step by step (static copy),
// drawn as a six-panel storyboard. `art` names the panel's ink drawing (src/ui/storyboard-art.js).
// Facts only (KAPTAN-BRIEF.md §0).

import { pick } from '../lib/locale.js';

export const SIX_STEPS = Object.freeze(
  [
    {
      title: pick('Bildirim gelir', 'A disclosure arrives'),
      art: 'arrive',
      text: pick(
        'KAP’ta yeni bir bildirim yayımlanır. Yapay zekâdan önce ön eleme çalışır: pay işlem görüyor mu, tedbir var mı, şirket listede mi?',
        'A new disclosure is published on KAP, Turkey’s public disclosure platform. Before the AI, the pre-screen runs: is the stock trading, is there a measure, is the company on the list?',
      ),
    },
    {
      title: pick('Sınıflandır ve oku', 'Classify and read'),
      art: 'read',
      text: pick(
        'Sınıflandırıcı türü bulur (E1–E4, filtre, diğer); Okuyucu tutarı, karşı tarafı ve süreyi çıkarır.',
        'Classifier finds the type (E1–E4, filter, other); Reader pulls out the amount, the counterparty and the term.',
      ),
    },
    {
      title: pick('Önemi ve kanıtı tart', 'Weigh materiality and evidence'),
      art: 'weigh',
      text: pick(
        'Önemlilik finansal rakamları ve piyasa değerini getirir; Kanıt benzer geçmiş olayları getirilerini görmeden seçer, istatistiği kod hesaplar.',
        'Materiality fetches the financials and market value; Evidence picks similar past events without seeing their returns, and code computes the statistics.',
      ),
    },
    {
      title: pick('Açıkları ara', 'Look for holes'),
      art: 'doubt',
      text: pick(
        'Şüpheci sızıntı ve abartı arar, gerekirse küçültür ya da veto eder; Uyum SPK tedbirlerine ve metne gizlenmiş talimatlara bakar.',
        'Skeptic looks for leaks and overstatement, and shrinks or vetoes if needed; Compliance checks SPK measures and instructions hidden in the text.',
      ),
    },
    {
      title: pick('Kurallar karar verir', 'Rules decide'),
      art: 'rules',
      text: pick(
        'Kural motoru E1–E4 kurallarını uygular; risk kapısı 16 kuralla (R01–R16) yalnızca küçültür ya da reddeder.',
        'Rule Engine applies the E1–E4 rules; Risk Gate, with 16 rules (R01–R16), only shrinks or rejects.',
      ),
    },
    {
      title: pick('Sen onaylarsın', 'You approve'),
      art: 'approve',
      text: pick(
        'Gerekçeli öneri senin önüne gelir. Otomatik işlem yok: onaylarsan işlemi kendi bankandan ya da aracı kurumundan girersin; onaylamazsan öneri bir sonraki borsa gününün 09:50’sinde düşer. Her adım Geçmiş’e yazılır.',
        'A reasoned proposal comes to you. No automatic trading: if you approve, you place the trade through your own bank or broker; if you don’t, the proposal lapses at 09:50 on the next trading day. Every step is written to History.',
      ),
    },
  ].map((step, index) => Object.freeze({ ...step, number: String(index + 1).padStart(2, '0') })),
);
