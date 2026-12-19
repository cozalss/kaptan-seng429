import * as THREE from "three";
import { NODE_LABELS, type NodeName } from "@/lib/domain";
import { AnchorLayer } from "./chart-anchors";
import { CHART_NODES, DETOUR_V, EXIT_LANE_V, HARBOUR, POSITIONS, ROADS, roadPoints, stampPoint, type ChartPoint, type Road } from "./chart-layout";
import type { ChartModel, ChartPin, PinState, StampTone } from "./chart-model";
import { isLit, tickPin, toneOf, type LampLook, type PinEntry } from "./chart-lamps";
import { Sailing } from "./chart-boat";
import { blotTexture, chartMaterial, pinParts, ribbon, roadMaterial, skyTexture } from "./chart-parts";
import { fitOverview, type FitPoint, type Pads } from "./chart-fit";
import { clamp01, InkSplash, introPose, pose, Shake, Shot, type Pose } from "./chart-cinema";

/** The page's own colours, read from its CSS tokens, so the chart follows the day and night look. */
export interface ChartPalette {
  paper: string;
  panel: string;
  ink: string;
  brand: string;
  north: string;
  gain: string;
  loss: string;
  ochre: string;
  muted: string;
  dark: boolean;
}

export interface ChartSceneOptions {
  reducedMotion: boolean;
  chartUrl: string;
  palette: ChartPalette;
}

type Frame = "wide" | "tall";

const MID = { u: 12.9, v: 0.6 };
/** A tall chart is stretched across the course, so the three analysts side by side keep room for their names. */
const TALL_SPREAD = 1.5;
/** Brass on a night chart; on paper a deeper gold that still reads on a washed-out projector. */
const BRASS = { dark: "#c99a3b", light: "#a87a0a" } as const;
/** Titles and labels keep this far from the frame's edge. */
const EDGE_PAD = 14;
/** Room each kind of point needs around it on screen (px): a node's name and lamp, a chapter mark, the stamp. */
const PADS: Readonly<Record<"wideNode" | "tallNode" | "mark" | "wideStamp" | "tallStamp" | "lane", Pads>> = {
  // Above a wide chart's nodes: the highest name, then the row of chapter marks over it.
  wideNode: [48, 48, 116, 58],
  tallNode: [52, 128, 44, 30],
  mark: [16, 16, 16, 16],
  wideStamp: [136, 136, 62, 62],
  tallStamp: [112, 112, 46, 46],
  lane: [8, 8, 8, 8],
};
const POINTER_PARALLAX = { x: 0.35, y: 0.2 } as const;
const DRAW_SECONDS = 0.8;
/** Between runs nothing hurries: the flag and the parallax are drawn at 20 frames a second, not 60–240. */
const IDLE_FRAME_S = 1 / 20;
/** Never more than 60 frames a second, whatever the screen's refresh rate (a little slack for a 60 Hz screen's jitter). */
const BUSY_FRAME_S = 1 / 60 - 0.003;
/** The overview's lens, and the chase camera's: behind the boat, above it, looking ahead at the next lamp. */
const OVERVIEW_FOV = 32;
const CHASE = { back: 3.4, up: 2.0, ahead: 2.8, fov: 50, swing: 0.45 } as const;
const UP = new THREE.Vector3(0, 1, 0);
/** A lit lamp keeps the loop awake this long, for its ignition (flash, streak, pop). */
const IGNITE_S = 1.2;
/** The stamp's slam lands this long after it starts falling (chart.css vc-stamp-slam): then the shake and the ink. */
const IMPACT_S = 0.24;
/** Beams keep sweeping this long after the stamp is down, then fade and the loop sleeps. */
const BEAMS_AFTER_S = 2.4;

interface RoadEntry {
  road: Road;
  curve: THREE.CatmullRomCurve3;
  planned: THREE.Mesh;
  inked: THREE.Mesh;
  inkMat: THREE.ShaderMaterial;
  length: number;
  /** Scene second the ink starts to run; null while not travelled. */
  startAt: number | null;
}

interface Ripple {
  mesh: THREE.Mesh;
  born: number;
  life: number;
  from: number;
  to: number;
  alpha: number;
}

function keyOf(r: Road): string {
  return `${r.from}>${r.to}`;
}

/**
 * The 3D sea chart of /simulation. Plain three.js, no React inside: the screen calls `setModel` with what the server
 * has sent so far and the scene eases towards it. Labels, the crew card and the stamp are the screen's own DOM; the
 * scene only moves the elements marked `data-anchor` (chart-anchors.ts) and sets a few `data-` flags on the frame
 * (`view`, `shot`, `stamp`, `tone`) that the page's CSS turns into letterbox, grain and the stamp's slam.
 */
export class ChartScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(OVERVIEW_FOV, 1, 0.1, 400);
  private readonly clock = new THREE.Timer();
  private readonly blot = blotTexture();
  private readonly chartMat: THREE.ShaderMaterial;
  private readonly sail: Sailing;
  private readonly pins = new Map<NodeName, PinEntry>();
  private readonly roads = new Map<string, RoadEntry>();
  private readonly ripples: Ripple[] = [];
  /** Ripples are recycled: one ring geometry, and meshes with their materials come back to this list. */
  private readonly rippleFree: THREE.Mesh[] = [];
  private readonly rippleGeo = new THREE.RingGeometry(0.9, 1, 64);
  private readonly anchors: AnchorLayer;
  private readonly splash: InkSplash;
  private readonly shake = new Shake();
  private vw = 1;
  private vh = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly gazeAim = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private paletteDark = false;
  private readonly roadLayer = new THREE.Group();
  private readonly pinLayer = new THREE.Group();
  /** The overview: where the camera rests and what it looks at. */
  private readonly look = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly homePose: Pose = pose(this.home, this.look, OVERVIEW_FOV);
  private readonly shotPose: Pose = pose();
  private readonly pointer = new THREE.Vector2();
  /** Where the camera looks, eased like its position, so the dive and the rise are one smooth move. */
  private readonly gaze = new THREE.Vector3();
  /** A scripted camera move (establishing shot, crane, settle); while set it owns the camera. */
  private shot: Shot | null = null;
  /** The establishing shot waits for the chart's paper (or a moment) before it starts. */
  private introPending: boolean;
  /** Banking into the boat's turns while chasing, and a slow drift; eased back to level over the chart. */
  private roll = 0;
  /** Space the frame's own furniture (title, legend, chapter band) takes at the top and bottom, in px. */
  private reserve = { top: 72, bottom: 56 };
  /** A run is watched from the boat: set when one starts, cleared once the boat is in and the camera rises again. */
  private voyage = false;
  private view: "overview" | "chase" = "overview";
  private sky: THREE.CanvasTexture | null = null;
  /** The same haze on the lamps and the boat; pushed out of reach while the camera is over the chart. */
  private readonly fog = new THREE.Fog(0xffffff, 400, 500);
  private readonly horizon = new THREE.Color();
  private readonly zenith = new THREE.Color();
  private readonly colors: Record<"paper" | "ink" | "brand" | "road" | "north" | "gain" | "loss" | "ochre" | "muted" | "brass" | "table", THREE.Color>;
  private frame: Frame = "wide";
  private model: ChartModel | null = null;
  private lastDraw = -1;
  /** Keep drawing until this scene second (a lamp's ignition, a ripple's tail). */
  private liveUntil = 0;
  /** The stamp: which one is on the chart, whether it is down, and when its slam lands (−1: none pending). */
  private stampKey = "";
  private stampDown = false;
  private impactAt = -1;
  /** Beams sweep while the run is watched and a little after the stamp; 0..1, eased. */
  private beamLevel = 0;
  private beamsUntil = 0;
  private texReady = false;
  /** Something changed that must be drawn on the next frame (a model, a size, a palette). */
  private dirty = true;
  private visible = true;
  private running = false;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly furniture: ResizeObserver;
  private readonly intersection: IntersectionObserver;

  constructor(
    private readonly host: HTMLElement,
    private readonly overlay: HTMLElement,
    private readonly opts: ChartSceneOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.renderer.domElement.className = "vc-canvas";
    host.prepend(this.renderer.domElement);
    this.introPending = !opts.reducedMotion;
    if (this.introPending) host.dataset.shot = "intro";

    const c = () => new THREE.Color();
    this.colors = { paper: c(), ink: c(), brand: c(), road: c(), north: c(), gain: c(), loss: c(), ochre: c(), muted: c(), brass: c(), table: c() };
    this.readPalette(opts.palette);

    this.chartMat = chartMaterial(null, this.colors.paper, this.colors.ink, this.colors.table);
    this.tuneChart(opts.palette.dark);
    const chart = new THREE.Mesh(new THREE.PlaneGeometry(120, 90), this.chartMat);
    chart.rotation.x = -Math.PI / 2;
    this.scene.add(chart);
    new THREE.TextureLoader().load(opts.chartUrl, (tex) => {
      if (this.disposed) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      (this.chartMat.uniforms.uMap as THREE.IUniform).value = tex;
      (this.chartMat.uniforms.uHasMap as THREE.IUniform).value = 1;
      this.texReady = true;
      this.dirty = true;
      this.kick();
    });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f9c, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 7);
    this.scene.add(sun);
    this.scene.add(this.roadLayer, this.pinLayer);

    this.sail = new Sailing(this.colors.north, this.blot, opts.reducedMotion);
    this.splash = new InkSplash(this.blot);
    this.scene.add(this.sail.group, this.sail.shadow, this.splash.group);

    this.anchors = new AnchorLayer(overlay, () => {
      this.dirty = true;
      this.kick();
    });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.furniture = new ResizeObserver(() => this.measureFurniture());
    for (const el of overlay.querySelectorAll("[data-furniture]")) this.furniture.observe(el);
    this.intersection = new IntersectionObserver(([e]) => {
      this.visible = Boolean(e?.isIntersecting);
      this.kick();
    });
    this.intersection.observe(host);
    host.addEventListener("pointermove", this.onPointer);
    host.addEventListener("pointerdown", this.skipIntro);
    host.addEventListener("wheel", this.skipIntro, { passive: true });
    window.addEventListener("keydown", this.skipIntro);
    document.addEventListener("visibilitychange", this.kick);
    this.resize();
    this.kick();
  }

  /** Fold in what the server has sent so far. */
  setModel(model: ChartModel): void {
    const fresh = !this.model || (model.course.length === 0 && this.sail.sailing);
    if (model.phase === "running") {
      if (!this.opts.reducedMotion) this.voyage = true;
      this.cancelIntro();
    }
    if (model.phase === "idle") this.voyage = false;
    this.model = model;
    this.anchors.collect(this.frame === "tall");
    const now = this.clock.getElapsed();
    for (const pin of model.pins) this.applyPin(pin, now);
    for (const [node, entry] of this.pins) if (!model.pins.some((p) => p.node === node)) entry.parts.group.visible = false;
    const inked = new Set(model.travelled.map(keyOf));
    model.travelled.forEach((r, i) => {
      const entry = this.roads.get(keyOf(r));
      if (entry && entry.startAt === null) entry.startAt = this.opts.reducedMotion ? -99 : now + Math.min(i, 3) * 0.05;
    });
    for (const [k, entry] of this.roads) {
      if (!inked.has(k)) {
        entry.startAt = null;
        (entry.inkMat.uniforms.uReveal as THREE.IUniform).value = 0;
      }
      const tone = entry.road.kind === "main" || entry.road.kind === "side" ? this.colors.road : this.colors.north;
      (entry.inkMat.uniforms.uColor as THREE.IUniform<THREE.Color>).value.copy(tone);
      // Only the course is pencilled in from the start; a side road, an exit or the detour shows once it is taken.
      entry.planned.visible = entry.road.kind === "main";
    }
    this.setCourse(model.course, fresh);
    this.syncStamp(now);
    this.dirty = true;
    this.kick();
  }

  setPalette(p: ChartPalette): void {
    this.readPalette(p);
    (this.chartMat.uniforms.uPaper as THREE.IUniform<THREE.Color>).value.copy(this.colors.paper);
    (this.chartMat.uniforms.uInk as THREE.IUniform<THREE.Color>).value.copy(this.colors.ink);
    (this.chartMat.uniforms.uEdge as THREE.IUniform<THREE.Color>).value.copy(this.colors.table);
    this.tuneChart(p.dark);
    this.buildRoads();
    this.buildPins();
    if (this.model) {
      // A new look rebuilds the pins and roads; the stamp's ink is laid again in the new colours, without a slam.
      this.stampDown = false;
      this.stampKey = "";
      this.setModel(this.model);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.furniture.disconnect();
    this.anchors.dispose();
    this.intersection.disconnect();
    this.host.removeEventListener("pointermove", this.onPointer);
    this.host.removeEventListener("pointerdown", this.skipIntro);
    this.host.removeEventListener("wheel", this.skipIntro);
    window.removeEventListener("keydown", this.skipIntro);
    document.removeEventListener("visibilitychange", this.kick);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((m) => m.dispose());
    });
    ((this.chartMat.uniforms.uMap as THREE.IUniform).value as THREE.Texture | null)?.dispose();
    this.rippleGeo.dispose();
    for (const m of this.rippleFree) (m.material as THREE.Material).dispose();
    this.splash.dispose();
    this.blot.dispose();
    this.sky?.dispose();
    this.clock.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ── colours ──────────────────────────────────────────────────────────────────
  private readPalette(p: ChartPalette): void {
    const c = this.colors;
    this.paletteDark = p.dark;
    this.host.dataset.tone = p.dark ? "dark" : "light";
    // On paper the sheet stays close to white so a projector's wash cannot swallow the ink; at night it is a deep blue.
    c.paper.set(p.dark ? p.panel : p.panel).lerp(new THREE.Color(p.dark ? "#16203a" : "#fbfaf6"), p.dark ? 0.35 : 0.5);
    c.ink.set(p.dark ? p.brand : p.ink);
    c.brand.set(p.brand);
    // The inked course: the brand's own ink at night; on paper the brand pulled a little towards the type's ink.
    c.road.set(p.brand);
    if (!p.dark) c.road.lerp(new THREE.Color(p.ink), 0.15);
    c.north.set(p.north);
    c.gain.set(p.gain);
    c.loss.set(p.loss);
    c.ochre.set(p.ochre);
    c.muted.set(p.muted);
    c.brass.set(p.dark ? BRASS.dark : BRASS.light);
    c.table.set(p.paper).lerp(new THREE.Color(p.dark ? "#000000" : "#c9ced8"), p.dark ? 0.25 : 0.3);
    this.renderer.setClearColor(c.table);
    // Seen only from the boat: a hazy horizon between table and paper, clearer air above it.
    this.horizon.copy(c.table).lerp(c.paper, 0.45);
    this.zenith.copy(c.paper).lerp(new THREE.Color(p.dark ? "#2a3a66" : "#ffffff"), p.dark ? 0.35 : 0.6);
    this.sky?.dispose();
    this.sky = skyTexture(this.horizon, this.zenith);
    this.scene.background = this.sky;
    this.fog.color.copy(this.horizon);
    this.scene.fog = this.fog;
  }

  /** The engraving is faint on paper (it must never compete on a projector) and a little stronger at night. */
  private tuneChart(dark: boolean): void {
    const u = this.chartMat.uniforms;
    (u.uHorizon as THREE.IUniform<THREE.Color>).value.copy(this.horizon);
    (u.uInkAmount as THREE.IUniform).value = dark ? 0.18 : 0.1;
    (u.uCloud as THREE.IUniform).value = this.opts.reducedMotion ? 0 : dark ? 0.1 : 0.035;
  }

  // ── layout ───────────────────────────────────────────────────────────────────
  private world(p: ChartPoint, y = 0): THREE.Vector3 {
    return this.worldInto(new THREE.Vector3(), p, y);
  }

  private readonly worldInto = (out: THREE.Vector3, p: ChartPoint, y = 0): THREE.Vector3 => {
    return this.frame === "wide" ? out.set(p.u - MID.u, y, p.v - MID.v) : out.set((p.v - MID.v) * TALL_SPREAD, y, p.u - MID.u);
  };

  private curveOf(road: Road): THREE.CatmullRomCurve3 {
    return new THREE.CatmullRomCurve3(
      roadPoints(road).map((p) => this.world(p)),
      false,
      "centripetal",
    );
  }

  private buildRoads(): void {
    for (const entry of this.roads.values()) {
      entry.planned.geometry.dispose();
      (entry.planned.material as THREE.Material).dispose();
      entry.inked.geometry.dispose();
      entry.inkMat.dispose();
    }
    this.roads.clear();
    this.roadLayer.clear();
    // On paper every line is heavier: a projector in daylight thins and greys whatever it shows.
    const dark = this.paletteDark;
    const head = dark ? new THREE.Color(0xffffff) : this.colors.ochre;
    for (const road of ROADS) {
      const curve = this.curveOf(road);
      const main = road.kind === "main";
      const plannedMat = roadMaterial(this.colors.ink, main ? (dark ? 0.5 : 0.62) : 0.26, main ? (dark ? 0.3 : 0.36) : 0.2, 1);
      const planned = ribbon(curve, main ? (dark ? 0.05 : 0.075) : 0.035, plannedMat);
      planned.mesh.visible = main;
      const soft = road.kind === "exit" || road.kind === "detour";
      const inkMat = roadMaterial(this.colors.road, soft ? (dark ? 0.72 : 0.9) : dark ? 0.95 : 1, 0, planned.length, soft ? (dark ? 0.42 : 0.55) : dark ? 0.58 : 0.66, head);
      const inked = ribbon(curve, soft ? (dark ? 0.15 : 0.19) : dark ? 0.19 : 0.25, inkMat);
      (plannedMat.uniforms.uLength as THREE.IUniform).value = planned.length;
      inked.mesh.position.y = 0.002;
      this.roadLayer.add(planned.mesh, inked.mesh);
      this.roads.set(keyOf(road), { road, curve, planned: planned.mesh, inked: inked.mesh, inkMat, length: planned.length, startAt: null });
    }
  }

  private buildPins(): void {
    for (const entry of this.pins.values()) {
      entry.parts.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | undefined;
        mat?.dispose();
      });
    }
    this.pins.clear();
    this.pinLayer.clear();
    const c = { paper: this.colors.paper.clone().lerp(new THREE.Color("#ffffff"), 0.6), ink: this.colors.ink, brass: this.colors.brass, north: this.colors.north, dark: this.paletteDark };
    CHART_NODES.forEach((node, i) => {
      const kind = node === HARBOUR ? "harbour" : node === "approval" ? "human" : kindOf(node);
      const parts = pinParts(kind, c, this.blot);
      parts.group.position.copy(this.world(POSITIONS[node] as ChartPoint));
      if (kind === "human") parts.group.rotation.y = this.frame === "wide" ? 0 : -Math.PI / 2;
      this.pinLayer.add(parts.group);
      this.pins.set(node, { node, parts, state: null, since: 0, phase: i * 2.399 });
    });
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.vw = w;
    this.vh = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const frame: Frame = w / h >= 1.05 ? "wide" : "tall";
    const rebuild = frame !== this.frame || this.roads.size === 0;
    this.frame = frame;
    (this.chartMat.uniforms.uFrame as THREE.IUniform).value = frame === "wide" ? 0 : 1;
    (this.chartMat.uniforms.uSpread as THREE.IUniform).value = frame === "wide" ? 1 : TALL_SPREAD;
    if (rebuild) {
      this.buildRoads();
      this.buildPins();
      if (this.model) {
        const m = this.model;
        this.model = null;
        this.sail.forget();
        this.stampDown = false;
        this.stampKey = "";
        this.setModel(m);
      } else this.placeBoatAtStart();
    }
    this.measureFurniture(false);
    this.fitCamera();
    this.dirty = true;
    this.kick();
  }

  /** The title, legend and chapter band are the frame's furniture: the overview is fitted between them. */
  private measureFurniture(refit = true): void {
    const h = this.host.clientHeight;
    let top = 0;
    let bottom = 0;
    for (const el of this.overlay.querySelectorAll<HTMLElement>("[data-furniture]")) {
      if (!el.offsetParent || el.offsetHeight === 0) continue;
      const y0 = el.offsetTop;
      if (y0 < h / 2) top = Math.max(top, y0 + el.offsetHeight);
      else bottom = Math.max(bottom, h - y0);
    }
    if (top === this.reserve.top && bottom === this.reserve.bottom) return;
    this.reserve = { top, bottom };
    if (!refit) return;
    this.fitCamera();
    this.dirty = true;
    this.kick();
  }

  /** Every point the overview must show, with the room its label (or the stamp, or a chapter mark) needs around it. */
  private fitPoints(): FitPoint[] {
    const wide = this.frame === "wide";
    const node = wide ? PADS.wideNode : PADS.tallNode;
    const pts: FitPoint[] = Object.values(POSITIONS).map((p) => ({ p: this.world(p), pads: node }));
    pts.push({ p: this.world(stampPoint(HARBOUR, !wide)), pads: wide ? PADS.wideStamp : PADS.tallStamp });
    pts.push({ p: this.dock(), pads: [46, 16, 24, 16] });
    for (const p of [{ u: 3.6, v: EXIT_LANE_V }, { u: 23.3, v: EXIT_LANE_V }, { u: 5.8, v: DETOUR_V }, { u: 16.6, v: DETOUR_V }]) pts.push({ p: this.world(p), pads: PADS.lane });
    return pts;
  }

  /** The overview (chart-fit.ts); the camera is put there only while nothing else owns it. */
  private fitCamera(): void {
    const wide = this.frame === "wide";
    const fit = fitOverview(this.fitPoints(), {
      vw: this.vw,
      vh: this.vh,
      aspect: this.camera.aspect,
      fov: OVERVIEW_FOV,
      tilt: wide ? 0.94 : 1.18,
      top: this.reserve.top + 10,
      bottom: this.reserve.bottom + 10,
      side: EDGE_PAD,
    });
    this.home.copy(fit.home);
    this.look.copy(fit.look);
    if (this.introPending) introPose(this.home, this.look, this.shotPose);
    if (!this.voyage && !this.shot) {
      const p = this.introPending ? this.shotPose : this.homePose;
      this.camera.position.copy(p.pos);
      this.camera.fov = p.fov;
      this.gaze.copy(p.gaze);
      this.camera.lookAt(this.gaze);
    }
    this.camera.updateProjectionMatrix();
  }

  // ── nodes ────────────────────────────────────────────────────────────────────
  private applyPin(pin: ChartPin, now: number): void {
    const entry = this.pins.get(pin.node);
    if (!entry) return;
    entry.parts.group.visible = true;
    if (entry.state === pin.state) return;
    const was = entry.state;
    entry.state = pin.state;
    entry.since = now;
    if (isLit(pin.state) && was !== null && was !== "done" && !this.opts.reducedMotion) {
      this.ripple(entry.parts.group.position, this.toneOf(pin.state), 2.1);
      this.liveUntil = Math.max(this.liveUntil, now + IGNITE_S);
    }
  }

  private toneOf(state: PinState): THREE.Color {
    return toneOf(state, this.colors);
  }

  private stampColor(tone: StampTone): THREE.Color {
    return tone === "gain" ? this.colors.gain : tone === "loss" ? this.colors.loss : tone === "north" ? this.colors.north : this.colors.road;
  }

  private ripple(at: THREE.Vector3, color: THREE.Color, to: number, life = 1.5, alpha = 0.65): void {
    let mesh = this.rippleFree.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 3;
    }
    (mesh.material as THREE.MeshBasicMaterial).color.copy(color);
    mesh.position.set(at.x, 0.016, at.z);
    this.scene.add(mesh);
    this.ripples.push({ mesh, born: this.clock.getElapsed(), life, from: 0.35, to, alpha });
  }

  private tickPins(t: number): void {
    const stamp = this.model?.stamp && this.stampDown ? this.stampColor(this.model.stamp.tone) : null;
    const look: LampLook = { t, still: this.opts.reducedMotion, dark: this.paletteDark, beamLevel: this.beamLevel, stamp, colors: this.colors };
    for (const entry of this.pins.values()) tickPin(entry, look, entry.node === HARBOUR);
  }

  // ── the stamp ────────────────────────────────────────────────────────────────
  /** Follow the model's stamp: a new one waits for the camera to be back over the chart, then comes down. */
  private syncStamp(now: number): void {
    const stamp = this.model?.stamp ?? null;
    const key = stamp ? `${stamp.at}-${stamp.word}` : "";
    if (key === this.stampKey) return;
    this.stampKey = key;
    this.stampDown = false;
    this.impactAt = -1;
    this.splash.clear();
    this.host.dataset.stamp = "";
    // Watched from the boat, it lands when the crane is over (see endShot); otherwise straight away, without a slam.
    if (stamp && !this.voyage && this.shot?.kind !== "crane") this.landStamp(now, false);
  }

  private landStamp(t: number, slam: boolean): void {
    const stamp = this.model?.stamp;
    if (!stamp || this.stampDown) return;
    this.stampDown = true;
    this.host.dataset.stamp = slam ? "slam" : "down";
    if (slam) {
      this.impactAt = t + IMPACT_S;
      this.beamsUntil = t + BEAMS_AFTER_S;
    } else this.splash.burst(this.world(stampPoint(stamp.at, this.frame === "tall")), this.stampColor(stamp.tone), t, true);
  }

  /** The slam lands: the table jolts, the ink flies and a ring runs out over the sea. */
  private impact(t: number): void {
    this.impactAt = -1;
    const stamp = this.model?.stamp;
    if (!stamp) return;
    const at = this.world(stampPoint(stamp.at, this.frame === "tall"));
    const color = this.stampColor(stamp.tone);
    this.shake.start(t, 0.007);
    this.splash.burst(at, color, t, false);
    this.ripple(at, color, 4.2, 1.3, 0.5);
  }

  // ── the boat ─────────────────────────────────────────────────────────────────
  private placeBoatAtStart(): void {
    this.sail.moor(this.dock(), this.frame === "wide" ? 0 : -Math.PI / 2);
  }

  /** The boat's mooring before the first node: just off the start of the course. */
  private dock(): THREE.Vector3 {
    return this.world(POSITIONS.route as ChartPoint).add(this.frame === "wide" ? new THREE.Vector3(-1.1, 0, 0.15) : new THREE.Vector3(0.15, 0, -1.1));
  }

  /** The line the boat sails for a chain of nodes: from the mooring along each road it took. */
  private courseLine(course: NodeName[]): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [this.dock(), this.world(POSITIONS[course[0] as string] as ChartPoint)];
    for (let i = 1; i < course.length; i++) {
      const road = ROADS.find((r) => r.from === course[i - 1] && r.to === course[i]);
      if (!road) {
        pts.push(this.world(POSITIONS[course[i] as string] as ChartPoint));
        continue;
      }
      const curve = this.curveOf(road);
      for (const p of curve.getPoints(Math.max(6, Math.round(curve.getLength() * 3))).slice(1)) pts.push(p);
    }
    return pts;
  }

  private setCourse(course: NodeName[], fresh: boolean): void {
    if (this.sail.follow(course, fresh, () => this.courseLine(course))) this.placeBoatAtStart();
  }

  // ── camera work ──────────────────────────────────────────────────────────────
  /** Any touch, wheel or key cuts the establishing shot short: a quick settle to the overview instead. */
  private readonly skipIntro = (): void => {
    if (this.introPending) {
      this.introPending = false;
      this.shot = new Shot("settle", { pos: this.camera.position, gaze: this.gaze, fov: this.camera.fov }, this.clock.getElapsed());
      this.kick();
    } else if (this.shot?.kind === "intro") {
      this.shot = new Shot("settle", { pos: this.camera.position, gaze: this.gaze, fov: this.camera.fov }, this.clock.getElapsed());
    }
  };

  /** A run starting hands the camera to the boat at once. */
  private cancelIntro(): void {
    this.introPending = false;
    if (this.shot && this.shot.kind !== "crane") this.shot = null;
    this.host.dataset.shot = "";
  }

  private endShot(kind: Shot["kind"], t: number): void {
    this.shot = null;
    this.host.dataset.shot = "";
    if (kind === "crane") this.landStamp(t, true);
  }

  private readonly onPointer = (e: PointerEvent): void => {
    const r = this.host.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  };

  /** The boat's heading on the chart (unit, horizontal), from the yaw it eases towards. */
  private heading(out: THREE.Vector3): THREE.Vector3 {
    const yaw = this.sail.group.rotation.y;
    return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  /** Behind and above the boat, with a slow hand-held drift; while it waits for an agent the camera swings round it. */
  private chaseSpot(out: THREE.Vector3, t: number, gap: number): THREE.Vector3 {
    const swing = gap < 0.05 ? Math.sin(t * 0.35) * CHASE.swing : 0;
    const back = this.heading(this.dir).applyAxisAngle(UP, swing);
    out.copy(this.sail.group.position).addScaledVector(back, -CHASE.back).setY(CHASE.up);
    return out.add(this.tmp.set(Math.sin(t * 0.63) * 0.07, Math.sin(t * 0.91 + 1) * 0.05, Math.cos(t * 0.52) * 0.06));
  }

  private chaseGaze(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.sail.group.position).addScaledVector(this.heading(this.dir), CHASE.ahead).setY(0.3);
  }

  /** `data-view` on the frame: the page hides the overview's furniture and lowers the letterbox while in the chase. */
  private setView(view: "overview" | "chase"): void {
    if (view === this.view && this.host.dataset.view === view) return;
    this.view = view;
    this.host.dataset.view = view;
  }

  // ── frame loop ───────────────────────────────────────────────────────────────
  /** Run the loop while the chart is on screen and the tab is visible; stop it otherwise. */
  private readonly kick = (): void => {
    if (this.disposed) return;
    const want = this.visible && document.visibilityState !== "hidden";
    if (want && !this.running) {
      this.running = true;
      this.dirty = true;
      this.clock.update();
      this.renderer.setAnimationLoop(this.tick);
    } else if (!want && this.running) {
      this.running = false;
      this.renderer.setAnimationLoop(null);
    }
  };

  private readonly tick = (): void => {
    this.clock.update();
    const t = this.clock.getElapsed();
    const still = this.opts.reducedMotion;
    const gap = this.sail.gap;
    let inking = false;
    for (const e of this.roads.values()) if (e.startAt !== null && t - e.startAt < DRAW_SECONDS) inking = true;
    // The establishing shot starts once the paper is there (or after a moment without it).
    if (this.introPending && (this.texReady || t > 1.2)) {
      this.introPending = false;
      this.shot = new Shot("intro", this.shotPose, t + 0.1);
    }
    // The camera rides with the boat while the run goes on and until the boat is in; then it cranes up to the overview.
    const chase = this.voyage && (this.model?.phase === "running" || gap > 0.05);
    if (chase && this.shot) {
      // A new run during a camera move: the boat has the camera.
      this.introPending = false;
      this.shot = null;
      this.host.dataset.shot = "";
    }
    if (this.voyage && !chase) {
      this.voyage = false;
      const lift = this.home.distanceTo(this.look) * 0.16;
      this.shot = new Shot("crane", { pos: this.camera.position, gaze: this.gaze, fov: this.camera.fov }, t, lift);
    }
    this.setView(chase ? "chase" : "overview");
    const wantBeams = !still && (chase || this.model?.phase === "running" || this.shot?.kind === "crane" || t < this.beamsUntil);
    const urgent =
      this.dirty || chase || this.introPending || this.shot !== null || this.shake.active || this.impactAt >= 0 || gap > 0.001 || inking || this.ripples.length > 0 || this.model?.phase === "running" || t < this.liveUntil || wantBeams || this.beamLevel > 0;
    const aim = chase ? this.chaseSpot(this.aim, t, gap) : still ? this.home : this.aim.set(this.home.x + this.pointer.x * POINTER_PARALLAX.x, this.home.y - this.pointer.y * POINTER_PARALLAX.y, this.home.z);
    const gazeAim = chase ? this.chaseGaze(this.gazeAim) : this.look;
    const fovAim = chase ? CHASE.fov : OVERVIEW_FOV;
    // A chart at rest (camera settled, no lamp breathing) is not drawn again until something moves.
    const settled = this.camera.position.distanceToSquared(aim) < 1e-6 && this.gaze.distanceToSquared(gazeAim) < 1e-6 && Math.abs(this.camera.fov - fovAim) < 0.01 && Math.abs(this.roll) < 1e-4;
    const breathing = !still && Boolean(this.model?.pins.some((p) => p.state === "waiting" || p.state === "awaited"));
    if (t - this.lastDraw < (urgent ? BUSY_FRAME_S : IDLE_FRAME_S)) return;
    if (!urgent && settled && !breathing) return;
    const dt = this.lastDraw < 0 ? 0 : Math.min(0.1, t - this.lastDraw);
    this.lastDraw = t;
    this.dirty = false;

    this.beamLevel += ((wantBeams ? 1 : 0) - this.beamLevel) * (1 - Math.exp(-dt * (wantBeams ? 3 : 2.4)));
    if (!wantBeams && this.beamLevel < 0.004) this.beamLevel = 0;
    for (const entry of this.roads.values()) {
      const u = entry.inkMat.uniforms.uReveal as THREE.IUniform;
      u.value = entry.startAt === null ? 0 : clamp01((t - entry.startAt) / DRAW_SECONDS);
    }
    this.tickPins(t);
    this.sail.tick(t, dt, this.model?.phase === "running", (at) => this.ripple(at, this.colors.ink, 0.34, 0.9, 0.2));
    this.tickRipples(t);
    if (this.impactAt >= 0 && t >= this.impactAt) this.impact(t);
    this.splash.tick(t);
    (this.chartMat.uniforms.uTime as THREE.IUniform).value = t;

    this.moveCamera(t, dt, chase, aim, gazeAim, fovAim);
    this.renderer.render(this.scene, this.camera);
    this.anchors.place({ camera: this.camera, vw: this.vw, vh: this.vh, wide: this.frame === "wide", chase: this.view === "chase", bottom: this.reserve.bottom, worldInto: this.worldInto });
  };

  private tickRipples(t: number): void {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i] as Ripple;
      const k = (t - r.born) / r.life;
      if (k >= 1) {
        this.scene.remove(r.mesh);
        this.rippleFree.push(r.mesh);
        this.ripples.splice(i, 1);
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      r.mesh.scale.setScalar(r.from + (r.to - r.from) * e);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.alpha * (1 - k);
    }
  }

  private moveCamera(t: number, dt: number, chase: boolean, aim: THREE.Vector3, gazeAim: THREE.Vector3, fovAim: number): void {
    let fov = this.camera.fov;
    if (this.opts.reducedMotion) {
      this.camera.position.copy(this.home);
      this.gaze.copy(this.look);
      fov = OVERVIEW_FOV;
      this.roll = 0;
    } else if (this.shot) {
      const k = this.shot.at(t, this.homePose, this.shotPose);
      this.camera.position.copy(this.shotPose.pos);
      this.gaze.copy(this.shotPose.gaze);
      fov = this.shotPose.fov;
      if (k >= 1) this.endShot(this.shot.kind, t);
    } else {
      const k = 1 - Math.exp(-dt * (chase ? 2.6 : 2.2));
      this.camera.position.lerp(aim, k);
      this.gaze.lerp(gazeAim, 1 - Math.exp(-dt * 3.2));
      fov += (fovAim - fov) * k;
    }
    // Bank into the boat's turns and drift a touch while chasing; level again over the chart.
    const rollAim = chase && !this.opts.reducedMotion ? THREE.MathUtils.clamp(-this.sail.yawRate * 0.09, -0.06, 0.06) + Math.sin(t * 0.4) * 0.01 : 0;
    this.roll += (rollAim - this.roll) * (1 - Math.exp(-dt * 2));
    if (Math.abs(this.roll) < 1e-4 && rollAim === 0) this.roll = 0;
    const haze = this.chartMat.uniforms.uHaze as THREE.IUniform<number>;
    haze.value += ((chase ? 1 : 0) - haze.value) * (1 - Math.exp(-dt * 2.2));
    this.fog.near = 400 + (12 - 400) * haze.value;
    this.fog.far = 500 + (44 - 500) * haze.value;
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.gaze);
    if (this.roll !== 0) this.camera.rotateZ(this.roll);
    this.shake.apply(this.camera, t);
  }
}

function kindOf(node: NodeName): "llm" | "code" {
  return NODE_LABELS[node].kind === "llm" ? "llm" : "code";
}
