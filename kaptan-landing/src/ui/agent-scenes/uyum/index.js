// Uyum's live plate: disclosures read one by one under a lantern whose light raises an SPK measure
// stamp or an instruction hidden in pale ink; the hidden line is struck, the slip flagged and dropped
// into a sealed box whose counter reads "Emir: 0". The scene contract (see ../SCENES.md): copy for
// the plate, a still for reduced motion, and create({ canvas }) → { setSize, render(elapsed), dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createUyumRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'uyum',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('gelen bildirim', 'incoming disclosure') }),
    Object.freeze({ key: 'b', text: pick('fenerin altında', 'under the lantern') }),
    Object.freeze({ key: 'c', text: pick('mühürlü kutu', 'sealed box') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: Uyum her bildirimde SPK tedbirini ve satır arasına gizlenmiş talimatı arar; şüpheli bildirim mühürlü kutuya düşer ve sayaç hep "Emir: 0" gösterir.', 'Animated diagram: Compliance checks every disclosure for an SPK (Capital Markets Board) measure and for an instruction hidden between the lines; a suspect disclosure drops into the sealed box and the counter always reads "Orders: 0".'),
  description:
    pick('Hareketli şema: bildirimler sırayla fenerin altındaki okuma sehpasına konur. Fenerin ışığı, şirket dosyasındaki SPK tedbir damgasını ya da satır arasına soluk mürekkeple gizlenmiş bir talimatı açığa çıkarır. Temiz bildirim işaretlenip yoluna devam eder; tedbirli bildirim durdurulur; gizli satırın üstü çizilir, bildirime bayrak takılır ve mühürlü kutuya düşürülür. Kutunun önündeki sayaç hep "Emir: 0" gösterir: kötü niyetli bir bildirimden emir çıkmaz.', 'Animated diagram: disclosures are set one by one on the reading desk under the lantern. The lantern’s light reveals the SPK (Capital Markets Board) measure stamp on the company file, or an instruction hidden between the lines in pale ink. A clean disclosure is marked and goes on its way; a disclosure under a measure is stopped; the hidden line is struck out, the disclosure is flagged and dropped into the sealed box. The counter in front of the box always reads "Orders: 0": a malicious disclosure yields no order.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createUyumRenderer({ canvas, keys });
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
