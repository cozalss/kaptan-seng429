import * as THREE from "three";

/**
 * The objects on the chart, built from plain geometry: no model files, no network. Every material that changes with
 * a node's state is the pin's own instance, so one node can dim while its neighbour lights.
 */

/** A soft round blot (shadows, lamp glow), drawn once on a canvas. */
export function blotTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A shadow laid on the paper under an object. */
export function shadowBlot(tex: THREE.Texture, radius: number, opacity: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.004;
  mesh.renderOrder = 1;
  return mesh;
}

/** The folded paper boat (the notice), bow towards +x, with the red pennant of the landing's boat. */
export function paperBoat(paper: THREE.Color, pennant: THREE.Color): { group: THREE.Group; hull: THREE.MeshStandardMaterial; flag: THREE.MeshStandardMaterial } {
  const v = (x: number, y: number, z: number) => [x, y, z];
  const top = 0.21;
  const tris: number[][] = [
    // the two hull sides
    ...[1, -1].flatMap((s) => [v(-0.56, top, 0.17 * s), v(0.56, top, 0.17 * s), v(0.33, 0, 0), v(-0.56, top, 0.17 * s), v(0.33, 0, 0), v(-0.33, 0, 0)]),
    // bow and stern
    v(0.56, top, 0.17), v(0.56, top, -0.17), v(0.33, 0, 0),
    v(-0.56, top, -0.17), v(-0.56, top, 0.17), v(-0.33, 0, 0),
    // the tented sail
    ...[1, -1].flatMap((s) => [v(-0.34, top, 0.07 * s), v(0.34, top, 0.07 * s), v(0, 0.7, 0)]),
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  const hull = new THREE.MeshStandardMaterial({ color: paper, roughness: 0.92, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const body = new THREE.Mesh(geo, hull);
  group.add(body);
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.7, 0, 0, 0.58, 0, -0.2, 0.66, 0], 3));
  flagGeo.computeVertexNormals();
  const flag = new THREE.MeshStandardMaterial({ color: pennant, roughness: 0.8, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(flagGeo, flag));
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), hull);
  mast.position.set(0, 0.77, 0);
  group.add(mast);
  return { group, hull, flag };
}

export interface PinParts {
  group: THREE.Group;
  /** Materials that fade together when the node is not reached. */
  body: THREE.Material[];
  lamp: THREE.MeshStandardMaterial | null;
  /** The lamp's glass, scaled for the pop when it lights. */
  lampMesh: THREE.Mesh | null;
  /** The brass halo, the small white-hot core and the pool of light on the paper under the lamp. */
  glow: THREE.Sprite | null;
  core: THREE.Sprite | null;
  pool: THREE.Mesh | null;
  /** Full sizes of the sprites, so a pop can scale them. */
  glowSize: number;
  coreSize: number;
  dot: THREE.Mesh | null;
  flag: THREE.Mesh | null;
  /** A lighthouse's sweeping beam (a pivot at the lamp, turned about y) and the anamorphic streak of its ignition. */
  beam: THREE.Group | null;
  beamMat: THREE.ShaderMaterial | null;
  flare: THREE.Sprite | null;
  flareSize: number;
  ring: THREE.Mesh;
  pulse: THREE.Mesh;
  cross: THREE.Group;
}

export interface PinColors {
  paper: THREE.Color;
  ink: THREE.Color;
  brass: THREE.Color;
  north: THREE.Color;
  /** On a dark chart the light adds up; on paper it has to be laid on with normal blending to show at all. */
  dark: boolean;
}

function std(color: THREE.Color, rough = 0.85, metal = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true });
}

function flatRing(inner: number, outer: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 64), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  mesh.renderOrder = 2;
  return mesh;
}

/** A stop mark beside a node the run broke on: two inked strokes. */
function crossMark(color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false });
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.075), mat);
    bar.rotation.x = -Math.PI / 2;
    bar.rotation.z = a;
    bar.position.y = 0.014;
    g.add(bar);
  }
  g.visible = false;
  return g;
}

/**
 * One node: an agent is a small lighthouse whose lamp lights when it reports; code is a plotting token whose centre
 * is inked; the person is the red flag; the harbour is the tall striped light where the decision is stamped.
 */
export function pinParts(kind: "llm" | "code" | "human" | "harbour", c: PinColors, blot: THREE.Texture): PinParts {
  const group = new THREE.Group();
  const body: THREE.Material[] = [];
  let lamp: THREE.MeshStandardMaterial | null = null;
  let lampMesh: THREE.Mesh | null = null;
  let glow: THREE.Sprite | null = null;
  let core: THREE.Sprite | null = null;
  let pool: THREE.Mesh | null = null;
  let glowSize = 0;
  let coreSize = 0;
  let dot: THREE.Mesh | null = null;
  let flag: THREE.Mesh | null = null;
  let beam: THREE.Group | null = null;
  let beamMat: THREE.ShaderMaterial | null = null;
  let flare: THREE.Sprite | null = null;
  let flareSize = 0;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    group.add(m);
    return m;
  };

  if (kind === "llm" || kind === "harbour") {
    const big = kind === "harbour" ? 1.45 : 1;
    const paper = std(c.paper);
    const ink = std(c.ink, 0.7);
    const brass = std(c.brass, 0.35, 0.55);
    body.push(paper, ink, brass);
    add(new THREE.CylinderGeometry(0.27 * big, 0.31 * big, 0.08, 40), paper, 0.04);
    add(new THREE.CylinderGeometry(0.12 * big, 0.17 * big, 0.52 * big, 24), kind === "harbour" ? paper : ink, 0.08 + 0.26 * big);
    if (kind === "harbour") {
      for (const y of [0.32, 0.56]) add(new THREE.CylinderGeometry(0.155, 0.165, 0.09, 24), ink, y);
      add(new THREE.ConeGeometry(0.2, 0.2, 24), ink, 0.08 + 0.52 * big + 0.27);
    }
    add(new THREE.TorusGeometry(0.13 * big, 0.028, 10, 32).rotateX(Math.PI / 2), brass, 0.08 + 0.52 * big);
    lamp = new THREE.MeshStandardMaterial({ color: c.brass, emissive: c.brass, emissiveIntensity: 0, roughness: 0.4, transparent: true });
    lampMesh = add(new THREE.SphereGeometry(0.1 * big, 20, 14), lamp, 0.08 + 0.52 * big + 0.1);
    const blend = c.dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    const lampY = 0.08 + 0.52 * big + 0.1;
    glowSize = 2.0 * big;
    glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: blot, color: c.brass, transparent: true, opacity: 0, depthWrite: false, blending: blend }));
    glow.scale.setScalar(glowSize);
    glow.position.y = lampY;
    glow.renderOrder = 4;
    coreSize = 0.55 * big;
    core = new THREE.Sprite(new THREE.SpriteMaterial({ map: blot, color: c.dark ? 0xfff6dc : 0xffe9a6, transparent: true, opacity: 0, depthWrite: false, blending: blend }));
    core.scale.setScalar(coreSize);
    core.position.y = lampY;
    core.renderOrder = 5;
    group.add(glow, core);
    pool = new THREE.Mesh(new THREE.PlaneGeometry(2.6 * big, 2.6 * big), new THREE.MeshBasicMaterial({ map: blot, color: c.brass, transparent: true, opacity: 0, depthWrite: false, blending: blend }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.006;
    pool.renderOrder = 1;
    group.add(pool);
    const lit = lightBeam(c.dark ? new THREE.Color("#fff1c9") : c.brass, c.dark, 3.4 * big, 0.5 * big);
    beam = lit.pivot;
    beamMat = lit.mat;
    beam.position.y = lampY;
    group.add(beam);
    flareSize = 2.8 * big;
    flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: blot, color: c.dark ? 0xfff3d6 : c.brass, transparent: true, opacity: 0, depthWrite: false, blending: blend }));
    flare.scale.set(flareSize, 0.16 * big, 1);
    flare.position.y = lampY;
    flare.renderOrder = 6;
    group.add(flare);
  } else if (kind === "code") {
    const paper = std(c.paper);
    const ink = new THREE.MeshBasicMaterial({ color: c.ink, transparent: true });
    body.push(paper, ink);
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.09, 48), paper, 0.045);
    // On paper the rim is heavier, so a plotting token never fades into the sheet on a projector.
    const rim = add(new THREE.RingGeometry(c.dark ? 0.21 : 0.19, c.dark ? 0.255 : 0.275, 48), ink, 0.092);
    rim.rotation.x = -Math.PI / 2;
    dot = add(new THREE.CircleGeometry(0.1, 32), ink, 0.093);
    dot.rotation.x = -Math.PI / 2;
  } else {
    const ink = std(c.ink, 0.6);
    const paper = std(c.paper);
    body.push(ink, paper);
    add(new THREE.CylinderGeometry(0.22, 0.26, 0.07, 32), paper, 0.035);
    add(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 8), ink, 0.5);
    const cloth = new THREE.MeshStandardMaterial({ color: c.north, roughness: 0.75, side: THREE.DoubleSide, transparent: true });
    body.push(cloth);
    const geo = new THREE.PlaneGeometry(0.46, 0.28, 10, 4);
    geo.translate(0.23, 0, 0);
    flag = add(geo, cloth, 0.84);
  }
  group.add(shadowBlot(blot, kind === "harbour" ? 0.75 : 0.5, 0.22));
  const ring = flatRing(0.4, 0.47);
  const pulse = flatRing(0.42, 0.48);
  const cross = crossMark(c.north);
  cross.position.set(0.55, 0, -0.45);
  group.add(ring, pulse, cross);
  return { group, body, lamp, lampMesh, glow, core, pool, glowSize, coreSize, dot, flag, beam, beamMat, flare, flareSize, ring, pulse, cross };
}

/**
 * A lighthouse beam: an open cone lying on its side from the lamp, brightest near the lamp and where it is seen
 * through its middle (a cheap stand-in for light in haze). Added light on a dark chart; laid on in amber on paper.
 */
export function lightBeam(color: THREE.Color, dark: boolean, length: number, radius: number): { pivot: THREE.Group; mat: THREE.ShaderMaterial } {
  const geo = new THREE.ConeGeometry(radius, length, 28, 1, true);
  geo.translate(0, -length / 2, 0);
  geo.rotateZ(Math.PI / 2);
  // Tipped a little down, so the far end of the beam grazes the paper.
  geo.rotateZ(-0.1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uColor: { value: color.clone() }, uOpacity: { value: 0 }, uLen: { value: length } },
    vertexShader: /* glsl */ `
      uniform float uLen;
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vAlong = clamp(length(position) / uLen, 0.0, 1.0);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float a = uOpacity * pow(1.0 - vAlong, 1.6) * smoothstep(0.0, 0.08, vAlong) * pow(facing, 1.3);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  const pivot = new THREE.Group();
  pivot.add(mesh);
  pivot.visible = false;
  return { pivot, mat };
}

/** A ribbon laid on the paper along a curve: the inked or pencilled road. Arc length rides in `aArc`. */
export function ribbon(curve: THREE.Curve<THREE.Vector3>, width: number, material: THREE.ShaderMaterial): { mesh: THREE.Mesh; length: number } {
  const length = curve.getLength();
  const n = Math.max(12, Math.ceil(length * 14));
  const pos: number[] = [];
  const arc: number[] = [];
  const side: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const nrm = new THREE.Vector3().crossVectors(up, tan).normalize().multiplyScalar(width / 2);
    pos.push(p.x + nrm.x, 0.01, p.z + nrm.z, p.x - nrm.x, 0.01, p.z - nrm.z);
    arc.push(t * length, t * length);
    side.push(1, -1);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aArc", new THREE.Float32BufferAttribute(arc, 1));
  geo.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 2;
  return { mesh, length };
}

/**
 * `core` is the share of the ribbon's half-width that is solid ink; the rest is a soft halo laid in the same ribbon
 * (one draw call). Edges are antialiased with fwidth. While the ink is still running, a bright head rides its front.
 */
export function roadMaterial(color: THREE.Color, opacity: number, dash: number, length: number, core = 1, head: THREE.Color = new THREE.Color(0xffffff)): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: color.clone() },
      uOpacity: { value: opacity },
      uDash: { value: dash },
      uReveal: { value: dash > 0 ? 1 : 0 },
      uLength: { value: length },
      uFlow: { value: 0 },
      uCore: { value: core },
      uHead: { value: head.clone() },
    },
    vertexShader: /* glsl */ `
      attribute float aArc;
      attribute float aSide;
      varying float vArc;
      varying float vSide;
      void main() {
        vArc = aArc;
        vSide = aSide;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uDash;
      uniform float uReveal;
      uniform float uLength;
      uniform float uFlow;
      uniform float uCore;
      uniform vec3 uHead;
      varying float vArc;
      varying float vSide;
      void main() {
        float front = uReveal * uLength;
        if (vArc > front + 0.001) discard;
        float a = 1.0;
        if (uDash > 0.0) {
          float x = (vArc - uFlow) / uDash;
          float w = max(fwidth(x), 1e-4);
          a = (1.0 - smoothstep(0.52 - w, 0.52 + w, fract(x))) * smoothstep(0.0, w * 1.5, fract(x));
        }
        float s = abs(vSide);
        float aa = max(fwidth(s), 1e-4);
        float body = 1.0 - smoothstep(uCore - aa, uCore + aa, s);
        float halo = uCore < 0.999 ? pow(1.0 - smoothstep(0.0, 1.0, s), 2.2) * 0.3 : 0.0;
        float alpha = max(body, halo) * a;
        float live = (uReveal > 0.001 && uReveal < 0.999) ? 1.0 : 0.0;
        // The wet head of the ink: a bright bead at the front with a short glowing tail behind it.
        float behind = front - vArc;
        float head = live * (exp(-pow(behind / 0.16, 2.0)) + 0.45 * exp(-behind / 0.9) * step(0.0, behind));
        head = min(head, 1.0);
        vec3 col = mix(uColor, uHead, head * 0.85);
        alpha = max(alpha * uOpacity, head * (1.0 - smoothstep(0.0, 1.0, s)) * 0.95);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The sea chart itself: the landing's engraved chart, re-inked in the page's own paper and ink so it follows day and
 * night. `uFrame` turns world space back into chart units, so the chart turns with the course on a tall screen.
 */
/** A vertical sky for the low camera: the horizon's haze at the bottom, clearer air at the top (screen space). */
export function skyTexture(horizon: THREE.Color, zenith: THREE.Color): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, `#${zenith.getHexString(THREE.SRGBColorSpace)}`);
    grad.addColorStop(0.62, `#${horizon.getHexString(THREE.SRGBColorSpace)}`);
    grad.addColorStop(1, `#${horizon.getHexString(THREE.SRGBColorSpace)}`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function chartMaterial(map: THREE.Texture | null, paper: THREE.Color, ink: THREE.Color, edge: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1 : 0 },
      uPaper: { value: paper.clone() },
      uInk: { value: ink.clone() },
      uEdge: { value: edge.clone() },
      uInkAmount: { value: 0.2 },
      uFrame: { value: 0 },
      uSpread: { value: 1 },
      uMid: { value: new THREE.Vector2(12.9, 0.6) },
      // Chart units covered by the image (u from, u span, v from, v span), mirrored so the coast meets the harbour.
      uRect: { value: new THREE.Vector4(-2.6, 40, -10.6, 26.7) },
      // Aerial perspective, for the camera that rides with the boat: far paper melts into the horizon's haze.
      uHaze: { value: 0 },
      uHorizon: { value: edge.clone() },
      // Slow cloud shadows drifting over the table; time only moves while frames are drawn, so asleep they hold still.
      uTime: { value: 0 },
      uCloud: { value: 0.08 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uPaper;
      uniform vec3 uInk;
      uniform vec3 uEdge;
      uniform float uInkAmount;
      uniform float uFrame;
      uniform float uSpread;
      uniform vec2 uMid;
      uniform vec4 uRect;
      uniform float uHaze;
      uniform vec3 uHorizon;
      uniform float uTime;
      uniform float uCloud;
      varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 c = uFrame < 0.5 ? vec2(vWorld.x, vWorld.z) + uMid : vec2(vWorld.z, vWorld.x / uSpread) + uMid;
        vec2 uv = vec2(1.0 - (c.x - uRect.x) / uRect.y, (c.y - uRect.z) / uRect.w);
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float lum = 1.0;
        if (uHasMap > 0.5 && inside > 0.5) lum = dot(texture2D(uMap, vec2(uv.x, 1.0 - uv.y), 1.7).rgb, vec3(0.299, 0.587, 0.114));
        float ink = (1.0 - smoothstep(0.12, 0.97, lum)) * uInkAmount;
        // A calm corridor along the course keeps the engraving from fighting the lamps and their names.
        float along = smoothstep(-2.5, 0.0, c.x) * (1.0 - smoothstep(26.5, 30.0, c.x));
        ink *= 1.0 - 0.7 * along * exp(-pow((c.y - 0.5) / 3.0, 2.0));
        vec3 col = mix(uPaper, uInk, ink);
        // The sheet fades into the table at its edges, and the paper has a fibre.
        vec2 d = (uv - 0.5) * 2.0;
        float edge = smoothstep(0.78, 1.12, max(abs(d.x), abs(d.y)));
        col = mix(col, uEdge, edge);
        col = mix(col, uEdge, smoothstep(0.5, 1.2, length(d)) * 0.3);
        col += (hash(floor(vWorld.xz * 90.0)) - 0.5) * 0.018;
        float cloud = vnoise(vWorld.xz * 0.085 + vec2(uTime * 0.035, uTime * 0.018)) * 0.65 + vnoise(vWorld.xz * 0.2 - vec2(uTime * 0.02, 0.0)) * 0.35;
        col *= 1.0 - uCloud * smoothstep(0.42, 0.85, cloud);
        float far = smoothstep(8.0, 30.0, distance(vWorld, cameraPosition));
        col = mix(col, uHorizon, far * uHaze);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
