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
  glow: THREE.Sprite | null;
  dot: THREE.Mesh | null;
  flag: THREE.Mesh | null;
  ring: THREE.Mesh;
  pulse: THREE.Mesh;
  cross: THREE.Group;
}

export interface PinColors {
  paper: THREE.Color;
  ink: THREE.Color;
  brass: THREE.Color;
  north: THREE.Color;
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
  let glow: THREE.Sprite | null = null;
  let dot: THREE.Mesh | null = null;
  let flag: THREE.Mesh | null = null;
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
    add(new THREE.SphereGeometry(0.1 * big, 20, 14), lamp, 0.08 + 0.52 * big + 0.1);
    glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: blot, color: c.brass, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(1.1 * big);
    glow.position.y = 0.08 + 0.52 * big + 0.1;
    group.add(glow);
  } else if (kind === "code") {
    const paper = std(c.paper);
    const ink = new THREE.MeshBasicMaterial({ color: c.ink, transparent: true });
    body.push(paper, ink);
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.09, 48), paper, 0.045);
    const rim = add(new THREE.RingGeometry(0.21, 0.255, 48), ink, 0.092);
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
  return { group, body, lamp, glow, dot, flag, ring, pulse, cross };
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

export function roadMaterial(color: THREE.Color, opacity: number, dash: number, length: number): THREE.ShaderMaterial {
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
      varying float vArc;
      varying float vSide;
      void main() {
        if (vArc > uReveal * uLength + 0.001) discard;
        if (uDash > 0.0 && fract((vArc - uFlow) / uDash) > 0.52) discard;
        float edge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
        gl_FragColor = vec4(uColor, uOpacity * edge);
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
      uInkAmount: { value: 0.32 },
      uFrame: { value: 0 },
      uMid: { value: new THREE.Vector2(12.9, 0.6) },
      // Chart units covered by the image (u from, u span, v from, v span), mirrored so the coast meets the harbour.
      uRect: { value: new THREE.Vector4(-2.6, 40, -10.6, 26.7) },
      // Aerial perspective, for the camera that rides with the boat: far paper melts into the horizon's haze.
      uHaze: { value: 0 },
      uHorizon: { value: edge.clone() },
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
      uniform vec2 uMid;
      uniform vec4 uRect;
      uniform float uHaze;
      uniform vec3 uHorizon;
      varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec2 c = uFrame < 0.5 ? vec2(vWorld.x, vWorld.z) + uMid : vec2(vWorld.z, vWorld.x) + uMid;
        vec2 uv = vec2(1.0 - (c.x - uRect.x) / uRect.y, (c.y - uRect.z) / uRect.w);
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float lum = 1.0;
        if (uHasMap > 0.5 && inside > 0.5) lum = dot(texture2D(uMap, vec2(uv.x, 1.0 - uv.y)).rgb, vec3(0.299, 0.587, 0.114));
        float ink = (1.0 - smoothstep(0.12, 0.97, lum)) * uInkAmount;
        vec3 col = mix(uPaper, uInk, ink);
        // The sheet fades into the table at its edges, and the paper has a fibre.
        vec2 d = (uv - 0.5) * 2.0;
        float edge = smoothstep(0.78, 1.12, max(abs(d.x), abs(d.y)));
        col = mix(col, uEdge, edge);
        col += (hash(floor(vWorld.xz * 90.0)) - 0.5) * 0.018;
        float far = smoothstep(8.0, 30.0, distance(vWorld, cameraPosition));
        col = mix(col, uHorizon, far * uHaze);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
