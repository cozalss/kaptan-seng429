// Şüpheci's live plate: draft proposals pinned to the lookout's board and swept with the spyglass;
// a find is ringed and the proposal is cut back or vetoed — never enlarged. The scene contract (see
// ../SCENES.md): copy for the plate, a still for reduced motion, and create({ canvas }) →
// { setSize, render(elapsed), dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createSkepticRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'supheci',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('taslak öneri', 'draft proposal') }),
    Object.freeze({ key: 'b', text: pick('açık arama', 'flaw search') }),
    Object.freeze({ key: 'c', text: pick('küçült / veto', 'shrink / veto') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: Şüpheci taslak öneriyi dürbünle tarar; sızıntı ya da abartı bulursa öneriyi küçültür veya veto eder, hiçbir zaman büyütmez.', 'Animated diagram: Skeptic sweeps the draft proposal with a spyglass; if it finds a leak or an overstatement it shrinks or vetoes the proposal, and never enlarges it.'),
  description:
    pick('Hareketli şema: taslak öneriler sırayla panoya iğnelenir ve dürbünle taranır. Fiyat bildirimden önce yükselmişse (sızıntı) bulgu daire içine alınır ve büyüklük çubuğu bir çizgiyle kısaltılır; abartılı bir ifade bulunursa öneri çizilip veto edilir; açık yoksa öneri olduğu gibi geçer. Büyütme seçeneği çizilir ve üstü çizilir: Şüpheci bir öneriyi büyütemez.', 'Animated diagram: draft proposals are pinned to the board one by one and swept with a spyglass. If the price rose before the disclosure (a leak), the finding is circled and the size bar is cut short with a line; if an overstated phrase is found, the proposal is struck out and vetoed; if there is no flaw, the proposal passes as it is. The option to enlarge is drawn and then struck out: Skeptic cannot enlarge a proposal.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createSkepticRenderer({ canvas, keys });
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
