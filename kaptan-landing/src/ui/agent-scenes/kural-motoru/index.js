// Kural Motoru's live plate: punched evidence cards read under a bridge of pins, set against the
// written E1–E4 thresholds and sorted through fixed gates — the same card twice, the same gate
// twice. The scene contract (see ../SCENES.md): copy for the plate, a still for reduced motion,
// and create({ canvas }) → { setSize, render(elapsed), dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createRuleEngineRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'kural-motoru',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('kanıt kartı', 'evidence card') }),
    Object.freeze({ key: 'b', text: pick('yazılı eşik', 'written threshold') }),
    Object.freeze({ key: 'c', text: pick('karar', 'decision') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: kanıt kartları E1–E4 kurallarının yazılı eşiklerinden geçer ve aynı girdi her seferinde aynı kutuya düşer.', 'Animated diagram: evidence cards pass through the written thresholds of rules E1–E4, and the same input falls into the same box every time.'),
  description:
    pick('Hareketli şema: kanıt kartları sırayla okunur; değerleri E1–E4 kurallarının yazılı eşikleriyle karşılaştırılır (örneğin E1 için 10 borsa gününde sermayenin en az %0,25’i) ve her kart kendi kapısından ilgili kutuya düşer, eşiği karşılamayan kart karar almaz. Aynı kart iki kez gelir ve iki kez de aynı kutuya düşer: aynı girdi, aynı karar. Hiçbir adım rastlantıya ya da bir dil modeline bağlı değildir.', 'Animated diagram: evidence cards are read one by one; their values are compared with the written thresholds of rules E1–E4 (for E1, for example, at least 0.25% of capital within 10 trading days), and each card falls through its own gate into its box; a card that misses the threshold gets no decision. The same card comes twice and falls into the same box both times: same input, same decision. No step depends on chance or on a language model.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createRuleEngineRenderer({ canvas, keys });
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
