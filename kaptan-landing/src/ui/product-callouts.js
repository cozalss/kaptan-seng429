// Numbered callouts for the two panel screenshots. x/y are percentages of the image size
// (1400x875 for the proposal, 1400x1439 for the "Why?" page), so the pins scale with the picture.
// Every text restates only what the screenshot shows.

import { pick } from '../lib/locale.js';

export const PRODUCT_CALLOUTS = Object.freeze({
  'panel-oneri': Object.freeze(
    [
      { x: 11, y: 56, text: pick('AL: KAPtan’ın önerisi (Koru Çelik hissesi, tek cümlelik neden).', 'AL means BUY: the proposal, with its one-sentence reason.') },
      { x: 25, y: 80.5, text: pick('Tutar: bu alım için 48.459 ₺.', 'The amount: 48.459 TL for this purchase.') },
      { x: 30.5, y: 91.5, text: pick('Onayla / Geç: sen onaylamadıkça hiçbir şey olmaz.', 'Approve / Skip: nothing happens unless you approve.') },
    ].map((c) => Object.freeze(c)),
  ),
  'panel-neden': Object.freeze(
    [
      { x: 7, y: 29.9, text: pick('Tek cümlelik gerekçe.', 'The one-sentence reason.') },
      { x: 19.6, y: 50.4, text: pick('Şirketin kendi sözleri ve kuralın eşiği (en az %0,25; bu olayda %0,31).', 'The company’s own words and the rule’s threshold (at least 0.25%; here 0.31%).') },
      { x: 19.6, y: 82, text: pick('Benzer olaylarda ne oldu: 64’ün 37’sinde piyasadan iyi gitti.', 'What happened in similar cases: 37 of 64 beat the market.') },
    ].map((c) => Object.freeze(c)),
  ),
});
