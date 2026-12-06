// Sınıflandırıcı's live plate: disclosure slips read, stamped with their type and filed into the
// six-hole locker. The scene contract (see ../SCENES.md): copy for the plate, a still for reduced
// motion, and create({ canvas }) → { setSize, render(elapsed), dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createClassifierRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'siniflandirici',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('gelen bildirim', 'incoming disclosure') }),
    Object.freeze({ key: 'b', text: pick('okuma ve etiket', 'reading and label') }),
    Object.freeze({ key: 'c', text: pick('raf', 'shelf') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: bildirim fişleri okunur, türü damgalanır (E1–E4, Filtre ya da Diğer) ve raftaki kendi gözüne konur.', 'Animated diagram: disclosure slips are read, stamped with their type (E1–E4, Filter or Other) and put into their own slot on the shelf.'),
  description:
    pick('Hareketli şema: bildirim fişleri sırayla okunur, her birine türü damgalanır — E1, E2, E3, E4, Filtre ya da Diğer — ve altı gözlü raftaki kendi gözüne konur; her gözün üstünde günün çetelesi tutulur.', 'Animated diagram: disclosure slips are read one by one, each is stamped with its type — E1, E2, E3, E4, Filter or Other — and put into its own slot on the six-slot shelf; above each slot the day’s tally is kept.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createClassifierRenderer({ canvas, keys });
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
