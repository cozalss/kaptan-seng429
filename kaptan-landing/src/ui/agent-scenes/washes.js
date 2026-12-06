// The plates' thin washes, mixed as pigment (src/lib/pigment): cast shadows and soft ground pools
// used to be a slate or indigo rgba() film, which greys out over the plate's white sheet; these are
// Kubelka–Munk mixes of the same pigment into the sheet at the same lightness, so a shadow reads as
// a clear indigo wash, as in the portraits. Each is a drop-in rgba() (still translucent: lines under
// it show, overlapping pools deepen). Built once when the first scene chunk loads (≈ 0.6 ms an entry),
// never per frame; only the lazy scene chunks import this file (not index.js).

import { INK } from '../../lib/ink3d/ink.js';
import { buildPalette } from '../../lib/pigment/pigment.js';

/** The cast shadows' pigment: indigo deepened toward sumi, rgb(43, 66, 97). */
const SLATE = '#2b4261';
/** The plate's ground: `.agent-scene__stage` is --color-paper-panel. */
const SHEET = INK.sheet;
/** Risk Kapısı's harbour water (risk-kapisi/scenery.js SHADE.water). */
const HARBOUR = '#e3e6e9';

export const WASH = buildPalette({
  /** A box's cast shadow on the ground (was rgba(43, 66, 97, 0.22)). */
  shadow: { wash: SLATE, over: SHEET, alpha: 0.22, fill: true },
  /** Okuyucu's lighter desk shadows (was rgba(43, 66, 97, 0.15)). */
  shadowLight: { wash: SLATE, over: SHEET, alpha: 0.15, fill: true },
  /** A barge's shadow on the harbour water (was rgba(43, 66, 97, 0.16)). */
  waterShadow: { wash: SLATE, over: HARBOUR, alpha: 0.16, fill: true },
  /** Soft ground pools under things in the air: indigo at 0.06 (0.045, 0.07 for the scale and the desk). */
  pool: { wash: INK.indigo, over: SHEET, alpha: 0.06, fill: true },
  poolFaint: { wash: INK.indigo, over: SHEET, alpha: 0.045, fill: true },
  poolDeep: { wash: INK.indigo, over: SHEET, alpha: 0.07, fill: true },
});
