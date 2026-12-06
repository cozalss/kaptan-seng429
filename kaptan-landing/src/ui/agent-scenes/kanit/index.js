// Kanıt's live plate: past events drawn from the event memory by their headings only — their later
// returns stay covered — laid in a row; once the choice is closed, the code lifts the covers and
// keeps the tally. The scene contract (see ../SCENES.md): copy for the plate, a still for reduced
// motion, and create({ canvas }) → { setSize, render(elapsed), dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createEvidenceRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'kanit',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('olay hafızası', 'event memory') }),
    Object.freeze({ key: 'b', text: pick('başlıkla seçim', 'chosen by heading') }),
    Object.freeze({ key: 'c', text: pick('kod: istatistik', 'code: statistics') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: Kanıt olay hafızasından benzer geçmiş olayları yalnızca başlıklarına bakarak seçer; örtülü getirileri seçimden sonra kod açar ve sayar.', 'Animated diagram: Evidence picks similar past events from the event memory by their headings alone; after the choice, code uncovers the hidden returns and counts them.'),
  description:
    pick('Hareketli şema: bir olay kartı gelir; olay hafızasının çekmecelerinden benzer geçmiş olayların kartları çıkar. Her kartın alt yarısı — sonraki getiri — örtülüdür; Kanıt kartları yalnızca başlıklarına bakarak seçer ve sıraya dizer. Seçim kapandıktan sonra örtüleri kod kaldırır ve istatistiği kod tutar.', 'Animated diagram: an event card arrives; cards of similar past events rise from the drawers of the event memory. The lower half of each card — the later return — is covered; Evidence picks the cards by their headings alone and lays them in a row. Once the choice is closed, code lifts the covers and code keeps the statistics.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createEvidenceRenderer({ canvas, keys });
    const state = createFrameState();
    return {
      setSize: renderer.setSize,
      render(elapsed) {
        renderer.render(frameAt(elapsed, state));
      },
      dispose: renderer.dispose,
    };
  },
});
