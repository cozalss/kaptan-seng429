// GLSL ES 1.00 (runs on WebGL1 and WebGL2) for the colophon's ink drop. A small stable-fluids solver
// after Volcomix/ink-drop (advect · divergence · Jacobi pressure · gradient subtract, itself after
// Xing Mei et al.'s ink-diffusion paper) and MarinovM03/suminagashi (vorticity confinement, the
// area-preserving drop that pushes the ink already on the water outward). Both MIT; see
// THIRD_PARTY_NOTICES.md. Velocity is stored in "page heights per second"; dye is two pigments:
// r = sumi, g = the indigo wash.

const HEAD = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
`;

export const VERTEX = `
attribute vec2 position;
varying vec2 vUv;
void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

// One Gaussian dab added to a field (velocity or dye). uRadius is σ² in page heights².
export const SPLAT = `${HEAD}
uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uAspect, uRadius;
void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  vec3 dab = exp(-dot(p, p) / uRadius) * uValue;
  gl_FragColor = vec4(texture2D(uTarget, vUv).rgb + dab, 1.0);
}
`;

// A drop opening: every point at distance d came from sqrt(d² − r²), so the ink already there is
// pushed out by a disc of radius r without losing area, and the disc fills with fresh ink.
export const BLOOM = `${HEAD}
uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uAspect, uRadius, uEdge;
void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  float d = length(p);
  vec2 from = p * sqrt(max(1.0 - uRadius * uRadius / max(d * d, 1e-10), 0.0));
  from.x /= uAspect;
  vec3 pushed = texture2D(uTarget, uPoint + from).rgb;
  float inside = 1.0 - smoothstep(uRadius - uEdge, uRadius + uEdge, d);
  gl_FragColor = vec4(mix(pushed, uValue, inside), 1.0);
}
`;

// Semi-Lagrangian advection; uDecay < 1 dries the dye / stills the water.
export const ADVECT = `${HEAD}
uniform sampler2D uVelocity, uSource;
uniform float uDt, uAspect, uDecay;
void main() {
  vec2 v = texture2D(uVelocity, vUv).xy;
  vec2 from = vUv - uDt * vec2(v.x / uAspect, v.y);
  gl_FragColor = vec4(texture2D(uSource, from).rgb * uDecay, 1.0);
}
`;

export const CURL = `${HEAD}
uniform sampler2D uVelocity;
uniform vec2 uTexel;
void main() {
  float l = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).y;
  float r = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).y;
  float b = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).x;
  gl_FragColor = vec4(0.5 * (r - l - t + b), 0.0, 0.0, 1.0);
}
`;

// Vorticity confinement: feeds the small curls back so the bloom's rim breaks into tendrils.
export const VORTICITY = `${HEAD}
uniform sampler2D uVelocity, uCurl;
uniform vec2 uTexel;
uniform float uStrength, uDt;
void main() {
  float l = texture2D(uCurl, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture2D(uCurl, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture2D(uCurl, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture2D(uCurl, vUv + vec2(0.0, uTexel.y)).x;
  float c = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(t) - abs(b), abs(r) - abs(l));
  force /= length(force) + 1e-5;
  force *= uStrength * c;
  force.y *= -1.0;
  vec2 v = texture2D(uVelocity, vUv).xy + force * uDt;
  gl_FragColor = vec4(clamp(v, -4.0, 4.0), 0.0, 1.0);
}
`;

// Divergence with solid walls at the page edges (the velocity reflects).
export const DIVERGENCE = `${HEAD}
uniform sampler2D uVelocity;
uniform vec2 uTexel;
void main() {
  vec2 c = texture2D(uVelocity, vUv).xy;
  float l = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
  float t = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
  if (vUv.x - uTexel.x < 0.0) l = -c.x;
  if (vUv.x + uTexel.x > 1.0) r = -c.x;
  if (vUv.y - uTexel.y < 0.0) b = -c.y;
  if (vUv.y + uTexel.y > 1.0) t = -c.y;
  gl_FragColor = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}
`;

// One Jacobi step of the pressure Poisson equation.
export const PRESSURE = `${HEAD}
uniform sampler2D uPressure, uDivergence;
uniform vec2 uTexel;
void main() {
  float l = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  float div = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((l + r + b + t - div) * 0.25, 0.0, 0.0, 1.0);
}
`;

export const GRADIENT = `${HEAD}
uniform sampler2D uPressure, uVelocity;
uniform vec2 uTexel;
void main() {
  float l = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  vec2 v = texture2D(uVelocity, vUv).xy - 0.5 * vec2(r - l, t - b);
  gl_FragColor = vec4(v, 0.0, 1.0);
}
`;

// Scales a field (pressure warm start; 0 clears).
export const SCALE = `${HEAD}
uniform sampler2D uTarget;
uniform float uValue;
void main() { gl_FragColor = uValue * texture2D(uTarget, vUv); }
`;

// The print: pigment → coverage on the paper, caught by the fibres (fine grain + long fibres),
// darker where the wet edge pooled, dense sumi going indigo as it thins. Premultiplied alpha over
// the CSS paper, so no ink means exactly the page. uMaxCover keeps the colophon's type legible.
export const DISPLAY = `${HEAD}
uniform sampler2D uDye;
uniform vec2 uDyeTexel;
uniform vec2 uRes;
uniform vec3 uSumi, uWash;
uniform float uMaxCover;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float amount(vec2 uv) {
  vec2 d = texture2D(uDye, uv).rg;
  return max(d.r, 0.0) + max(d.g, 0.0);
}

void main() {
  vec2 px = vUv * uRes;
  float fibre = noise(px * 0.55) * 0.45 + noise(px * 0.16) * 0.3 + noise(px * vec2(0.012, 0.09)) * 0.25;

  vec2 ink = max(texture2D(uDye, vUv).rg, 0.0);
  float a = ink.r + ink.g;
  vec2 sx = vec2(uDyeTexel.x * 2.0, 0.0);
  vec2 sy = vec2(0.0, uDyeTexel.y * 2.0);
  float al = amount(vUv - sx);
  float ar = amount(vUv + sx);
  float ab = amount(vUv - sy);
  float at = amount(vUv + sy);
  float edge = clamp(length(vec2(ar - al, at - ab)) * 1.6, 0.0, 0.35);

  float cover = 1.0 - exp(-a * 1.7);
  cover = cover * (0.72 + 0.56 * fibre) + edge * smoothstep(0.02, 0.2, a);
  // thin ink only takes on the raised fibres: granulation instead of a smooth gradient
  cover *= smoothstep(0.0, 0.16, cover - (0.55 - fibre) * 0.12);
  cover = uMaxCover * (1.0 - exp(-max(cover, 0.0) * 1.8 / uMaxCover));

  float sumi = ink.r / (a + 1e-4) * smoothstep(0.04, 0.7, a);
  vec3 tint = mix(uWash, uSumi, sumi);
  gl_FragColor = vec4(tint * cover, cover);
}
`;
