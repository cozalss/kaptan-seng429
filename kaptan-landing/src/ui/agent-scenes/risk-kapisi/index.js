// Risk Kapısı's live plate: proposal barges pass sixteen rule bollards R01–R16 on a canal; a rule
// may cut a stack down or turn a barge back, never enlarge it; once a loop the kill switch on the
// gate unmoors the queue while the harbour stays tied up. The scene contract (see ../SCENES.md):
// copy for the plate, a still for reduced motion, and create({ canvas }) → { setSize, render, dispose }.

import { STILL_ELAPSED, createFrameState, frameAt } from './model.js';
import { createGateRenderer } from './render.js';
import { pick } from '../../../lib/locale.js';

export default Object.freeze({
  id: 'risk-kapisi',
  legend: Object.freeze([
    Object.freeze({ key: 'a', text: pick('öneri kuyruğu', 'proposal queue') }),
    Object.freeze({ key: 'b', text: pick('kurallar R01–R16', 'rules R01–R16') }),
    Object.freeze({ key: 'c', text: pick('karar sende', 'your call') }),
  ]),
  // spoken as the plate's text alternative: one sentence
  summary:
    pick('Hareketli şema: öneriler R01–R16 kurallarının önünden geçer; kurallar bir öneriyi yalnızca küçültür ya da reddeder. Otomatik fren yoktur: paran düşse bile ne yapacağına sen karar verirsin.', 'Animated diagram: proposals pass the rules R01–R16; the rules can only shrink a proposal or reject it. There is no automatic brake: even if your money falls, you decide what to do.'),
  description:
    pick('Hareketli şema: öneriler, yükü bir kâğıt destesi olan mavnalar olarak kanalda R01–R16 numaralı on altı kural babasının önünden geçer. Bir kural yükü yalnızca keserek küçültür ya da mavnayı geri çevirir; hiçbir kural yükü büyütmez. Geçenler kapıda aynen ya da küçültülmüş olarak damgalanır. Kapıda otomatik bir fren yoktur: döngüde bir kez kapının yanındaki kol çekilir, çünkü ne zaman duracağına sen karar verirsin; limandaki mavnalar bağlı kalır, elindeki paylar satılmaz.', 'Animated diagram: proposals, as barges loaded with a stack of paper, pass sixteen rule bollards numbered R01–R16 along the canal. A rule only shrinks the load by cutting it, or turns the barge back; no rule enlarges the load. The barges that pass are stamped at the gate, as is or shrunk. There is no automatic brake at the gate: once a loop the lever beside the gate is pulled, because you decide when to stop; the barges in the harbour stay tied up, and the shares you hold are not sold.'),
  stillElapsed: STILL_ELAPSED,
  /** @param {{ canvas: HTMLCanvasElement, keys?: Float32Array | null }} options (`keys`: see ../keys.js) */
  create({ canvas, keys = null }) {
    const renderer = createGateRenderer({ canvas, keys });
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
