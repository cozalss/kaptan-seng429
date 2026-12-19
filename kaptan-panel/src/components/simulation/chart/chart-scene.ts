import * as THREE from "three";
import { NODE_LABELS, type NodeName } from "@/lib/domain";
import type { StageKey } from "../stages";
import { CHART_NODES, HARBOUR, POSITIONS, ROADS, roadPoints, STAGE_ROWS, STAMP_SEA, stageAnchor, type ChartPoint, type Road } from "./chart-layout";
import type { ChartModel, ChartPin, PinState, StampTone } from "./chart-model";
import { blotTexture, chartMaterial, paperBoat, pinParts, ribbon, roadMaterial, shadowBlot, skyTexture, type PinParts } from "./chart-parts";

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
const BRASS = "#c99a3b";
/** Titles and labels keep this far from the frame's edge. */
const EDGE_PAD = 14;
/** One lifted tier of stage titles: a title's height and a little air. */
const TIER_PX = 26;
const MAX_TIER = 2;
const TITLE_GAP = 12;
/** The tall chart sets a node's name beside its lamp, this far to the right. */
const SIDE_OFFSET = 16;
const POINTER_PARALLAX = { x: 0.35, y: 0.2 } as const;
const BOAT_SPEED = 5.5; // chart units per second, at most
/** Seconds the boat takes, at most, to sail the rest of its course once the run has ended. */
const ARRIVE_S = 3.5;
const DRAW_SECONDS = 0.55;
/** Between runs nothing hurries: the flag and the parallax are drawn at 20 frames a second, not 60–240. */
const IDLE_FRAME_S = 1 / 20;
/** Never more than 60 frames a second, whatever the screen's refresh rate (a little slack for a 60 Hz screen's jitter). */
const BUSY_FRAME_S = 1 / 60 - 0.003;
/** The overview's lens, and the chase camera's: behind the boat, above it, looking ahead at the next lamp. */
const OVERVIEW_FOV = 32;
const CHASE = { back: 3.4, up: 2.0, ahead: 2.8, fov: 50, swing: 0.45 } as const;
const UP = new THREE.Vector3(0, 1, 0);

interface PinEntry {
  node: NodeName;
  parts: PinParts;
  state: PinState | null;
  /** When the current state began (scene seconds), for one-off motion. */
  since: number;
}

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

/** One element the scene moves: where it belongs on the chart and what the scene last wrote to it. */
interface Anchor {
  el: HTMLElement;
  kind: "stage" | "node" | "stamp" | "crew";
  stage: StageKey | null;
  /** Its place on the chart, from its attributes at the time it was found. */
  at: ChartPoint;
  lift: number;
  /** Own width in px, kept up to date by a ResizeObserver (never read per frame). */
  w: number;
  /** Set beside the lamp (tall chart) instead of centred on it. */
  beside: boolean;
  tf: string;
  vis: string;
  op: string;
  lifted: number;
  dx: number;
}

interface Placed {
  a: Anchor;
  x: number;
  y: number;
  hidden: boolean;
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
 * scene only moves the elements marked `data-anchor` to the screen point of the node or stage they belong to.
 */
export class ChartScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(OVERVIEW_FOV, 1, 0.1, 200);
  private readonly clock = new THREE.Timer();
  private readonly blot = blotTexture();
  private readonly chart: THREE.Mesh;
  private readonly chartMat: THREE.ShaderMaterial;
  private readonly boat: ReturnType<typeof paperBoat>;
  private readonly boatShadow: THREE.Mesh;
  private readonly pins = new Map<NodeName, PinEntry>();
  private readonly roads = new Map<string, RoadEntry>();
  private readonly ripples: Ripple[] = [];
  /** Ripples are recycled: one ring geometry, and meshes with their materials come back to this list. */
  private readonly rippleFree: THREE.Mesh[] = [];
  private readonly rippleGeo = new THREE.RingGeometry(0.9, 1, 64);
  private anchors: Anchor[] = [];
  private readonly anchorOf = new Map<Element, Anchor>();
  private readonly placed: Placed[] = [];
  private readonly sizer: ResizeObserver;
  private vw = 1;
  private vh = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly gazeAim = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private paletteDark = false;
  private readonly roadLayer = new THREE.Group();
  private readonly pinLayer = new THREE.Group();
  private readonly look = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly pointer = new THREE.Vector2();
  /** Where the camera looks, eased like its position, so the dive and the rise are one smooth move. */
  private readonly gaze = new THREE.Vector3();
  /** A run is watched from the boat: set when one starts, cleared once the boat is in and the camera rises again. */
  private voyage = false;
  /** The boat's speed once the run is over (0 while it runs): see tickBoat. */
  private hurry = 0;
  private view: "overview" | "chase" = "overview";
  private sky: THREE.CanvasTexture | null = null;
  /** The same haze on the lamps and the boat; pushed out of reach while the camera is over the chart. */
  private readonly fog = new THREE.Fog(0xffffff, 400, 500);
  private readonly horizon = new THREE.Color();
  private readonly zenith = new THREE.Color();
  private readonly colors: Record<"paper" | "ink" | "brand" | "north" | "gain" | "loss" | "ochre" | "muted" | "brass" | "table", THREE.Color>;
  private frame: Frame = "wide";
  private model: ChartModel | null = null;
  private boatPath: THREE.CatmullRomCurve3 | null = null;
  private boatCourse: NodeName[] = [];
  private boatS = 0;
  private wakeAt = 0;
  private lastDraw = -1;
  /** Something changed that must be drawn on the next frame (a model, a size, a palette). */
  private dirty = true;
  private visible = true;
  private running = false;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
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

    this.colors = {
      paper: new THREE.Color(),
      ink: new THREE.Color(),
      brand: new THREE.Color(),
      north: new THREE.Color(),
      gain: new THREE.Color(),
      loss: new THREE.Color(),
      ochre: new THREE.Color(),
      muted: new THREE.Color(),
      brass: new THREE.Color(BRASS),
      table: new THREE.Color(),
    };
    this.readPalette(opts.palette);

    this.chartMat = chartMaterial(null, this.colors.paper, this.colors.ink, this.colors.table);
    (this.chartMat.uniforms.uHorizon as THREE.IUniform<THREE.Color>).value.copy(this.horizon);
    this.chart = new THREE.Mesh(new THREE.PlaneGeometry(120, 90), this.chartMat);
    this.chart.rotation.x = -Math.PI / 2;
    this.scene.add(this.chart);
    new THREE.TextureLoader().load(opts.chartUrl, (tex) => {
      if (this.disposed) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      (this.chartMat.uniforms.uMap as THREE.IUniform).value = tex;
      (this.chartMat.uniforms.uHasMap as THREE.IUniform).value = 1;
      this.dirty = true;
      this.kick();
    });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f9c, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 7);
    this.scene.add(sun);
    this.scene.add(this.roadLayer, this.pinLayer);

    this.boat = paperBoat(new THREE.Color("#f7f5ef"), this.colors.north);
    this.boat.group.scale.setScalar(1.35);
    this.boatShadow = shadowBlot(this.blot, 0.8, 0.4);
    this.scene.add(this.boat.group, this.boatShadow);

    this.sizer = new ResizeObserver((entries) => {
      for (const e of entries) {
        const a = this.anchorOf.get(e.target);
        if (a) a.w = (e.target as HTMLElement).offsetWidth;
      }
      this.dirty = true;
      this.kick();
    });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.intersection = new IntersectionObserver(([e]) => {
      this.visible = Boolean(e?.isIntersecting);
      this.kick();
    });
    this.intersection.observe(host);
    host.addEventListener("pointermove", this.onPointer);
    document.addEventListener("visibilitychange", this.kick);
    this.resize();
    this.kick();
  }

  /** Fold in what the server has sent so far. */
  setModel(model: ChartModel): void {
    const fresh = !this.model || (model.course.length === 0 && this.boatCourse.length > 0);
    if (model.phase === "running" && !this.opts.reducedMotion) this.voyage = true;
    if (model.phase === "idle") this.voyage = false;
    this.model = model;
    this.collectAnchors();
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
      const tone = entry.road.kind === "main" || entry.road.kind === "side" ? this.colors.brand : this.colors.north;
      (entry.inkMat.uniforms.uColor as THREE.IUniform<THREE.Color>).value.copy(tone);
      // Only the course is pencilled in from the start; a side road, an exit or the detour shows once it is taken.
      entry.planned.visible = entry.road.kind === "main";
    }
    this.setCourse(model.course, fresh);
    this.dirty = true;
    this.kick();
  }

  setPalette(p: ChartPalette): void {
    this.readPalette(p);
    (this.chartMat.uniforms.uPaper as THREE.IUniform<THREE.Color>).value.copy(this.colors.paper);
    (this.chartMat.uniforms.uInk as THREE.IUniform<THREE.Color>).value.copy(this.colors.ink);
    (this.chartMat.uniforms.uEdge as THREE.IUniform<THREE.Color>).value.copy(this.colors.table);
    (this.chartMat.uniforms.uHorizon as THREE.IUniform<THREE.Color>).value.copy(this.horizon);
    (this.chartMat.uniforms.uInkAmount as THREE.IUniform).value = p.dark ? 0.18 : 0.22;
    this.buildRoads();
    this.buildPins();
    if (this.model) this.setModel(this.model);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.sizer.disconnect();
    this.intersection.disconnect();
    this.host.removeEventListener("pointermove", this.onPointer);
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
    c.paper.set(p.dark ? p.panel : p.paper).lerp(new THREE.Color(p.dark ? "#16203a" : "#f6f4ee"), p.dark ? 0.35 : 0.55);
    c.ink.set(p.dark ? p.brand : p.ink);
    c.brand.set(p.brand);
    c.north.set(p.north);
    c.gain.set(p.gain);
    c.loss.set(p.loss);
    c.ochre.set(p.ochre);
    c.muted.set(p.muted);
    c.table.set(p.paper).lerp(new THREE.Color(p.dark ? "#000000" : "#c9ced8"), p.dark ? 0.25 : 0.35);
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

  // ── layout ───────────────────────────────────────────────────────────────────
  private world(p: ChartPoint, y = 0): THREE.Vector3 {
    return this.worldInto(new THREE.Vector3(), p, y);
  }

  private worldInto(out: THREE.Vector3, p: ChartPoint, y = 0): THREE.Vector3 {
    return this.frame === "wide" ? out.set(p.u - MID.u, y, p.v - MID.v) : out.set(p.v - MID.v, y, p.u - MID.u);
  }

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
    for (const road of ROADS) {
      const curve = this.curveOf(road);
      const main = road.kind === "main";
      const plannedMat = roadMaterial(this.colors.ink, main ? 0.5 : 0.26, main ? 0.3 : 0.2, 1);
      const planned = ribbon(curve, main ? 0.05 : 0.035, plannedMat);
      planned.mesh.visible = main;
      const soft = road.kind === "exit" || road.kind === "detour";
      const inkMat = roadMaterial(this.colors.brand, soft ? 0.72 : 0.95, 0, planned.length, soft ? 0.42 : 0.58);
      const inked = ribbon(curve, soft ? 0.15 : 0.19, inkMat);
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
    for (const node of CHART_NODES) {
      const kind = node === HARBOUR ? "harbour" : node === "approval" ? "human" : kindOf(node);
      const parts = pinParts(kind, c, this.blot);
      parts.group.position.copy(this.world(POSITIONS[node] as ChartPoint));
      if (kind === "human") parts.group.rotation.y = this.frame === "wide" ? 0 : -Math.PI / 2;
      this.pinLayer.add(parts.group);
      this.pins.set(node, { node, parts, state: null, since: 0 });
    }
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
    if (rebuild) {
      this.buildRoads();
      this.buildPins();
      if (this.model) {
        const m = this.model;
        this.model = null;
        this.boatCourse = [];
        this.setModel(m);
      } else this.placeBoatAtStart();
    }
    this.fitCamera();
    this.dirty = true;
    this.kick();
  }

  /** Back off along the view direction until every node (and a margin of sea) is inside the frame. */
  private fitCamera(): void {
    // The overview is measured with a probe, so a resize during a chase does not yank the camera off the boat.
    const probe = new THREE.PerspectiveCamera(OVERVIEW_FOV, this.camera.aspect, 0.1, 200);
    const pts = Object.values(POSITIONS).map((p) => this.world(p));
    const box = new THREE.Box3().setFromPoints(pts).expandByVector(new THREE.Vector3(1.4, 0, 1.4));
    // The stamp's sea and (on a wide chart) the row of stage names are part of the picture too.
    const extra = new THREE.Box3().setFromPoints([this.world(STAMP_SEA)]).expandByVector(this.frame === "wide" ? new THREE.Vector3(2.2, 0, 1.0) : new THREE.Vector3(1.6, 0, 2.2));
    box.union(extra);
    if (this.frame === "wide") box.expandByPoint(this.world({ u: MID.u, v: STAGE_ROWS.single - 0.3 }));
    const center = box.getCenter(new THREE.Vector3());
    const tilt = this.frame === "wide" ? 0.98 : 1.18; // radians above the horizon
    const dir = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const corners = [box.min, box.max, new THREE.Vector3(box.min.x, 0, box.max.z), new THREE.Vector3(box.max.x, 0, box.min.z)].flatMap((p) => [p.clone().setY(0), p.clone().setY(1.1)]);
    let lo = 4;
    let hi = 160;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2;
      probe.position.copy(center).addScaledVector(dir, d);
      probe.lookAt(center);
      probe.updateMatrixWorld();
      const fits = corners.every((p) => {
        const s = p.clone().project(probe);
        return Math.abs(s.x) <= 0.94 && s.y <= 0.84 && s.y >= -0.88;
      });
      if (fits) hi = d;
      else lo = d;
    }
    this.home.copy(center).addScaledVector(dir, hi);
    this.look.copy(center);
    if (!this.voyage) {
      this.camera.position.copy(this.home);
      this.camera.fov = OVERVIEW_FOV;
      this.gaze.copy(center);
      this.camera.lookAt(center);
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
    const lit = pin.state === "done" || pin.state === "stopped" || pin.state === "failed" || pin.state === "waiting";
    if (lit && was !== null && was !== "done" && !this.opts.reducedMotion) this.ripple(entry.parts.group.position, this.toneOf(pin.state), 2.1);
  }

  private toneOf(state: PinState): THREE.Color {
    if (state === "stopped" || state === "failed") return this.colors.north;
    if (state === "waiting") return this.colors.ochre;
    return this.colors.brand;
  }

  private stampColor(tone: StampTone): THREE.Color {
    return tone === "gain" ? this.colors.gain : tone === "loss" ? this.colors.loss : tone === "north" ? this.colors.north : this.colors.muted;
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
    const still = this.opts.reducedMotion;
    const stampTone = this.model?.stamp ? this.stampColor(this.model.stamp.tone) : null;
    for (const entry of this.pins.values()) {
      const p = entry.parts;
      const s = entry.state ?? "idle";
      const fade = s === "idle" ? 0.62 : s === "ahead" ? 0.5 : s === "unreached" ? 0.3 : s === "passed" ? 0.78 : 1;
      for (const m of p.body) m.opacity = fade;
      const lit = s === "done" || s === "stopped" || s === "failed" || s === "waiting";
      const tone = this.toneOf(s);
      const stamped = entry.node === HARBOUR && stampTone !== null;
      if (p.lamp) this.lightLamp(entry, s, lit || stamped, stamped ? stampTone : null, fade, t);
      if (p.dot) p.dot.visible = lit;
      const ring = p.ring.material as THREE.MeshBasicMaterial;
      ring.color.copy(tone);
      ring.opacity = lit ? 0.9 : s === "passed" ? 0.35 : 0;
      const pulse = p.pulse.material as THREE.MeshBasicMaterial;
      const breathing = (s === "awaited" || s === "waiting") && !still;
      const k = breathing ? (t * 0.8) % 1 : 0;
      pulse.color.copy(s === "waiting" ? this.colors.ochre : this.colors.brand);
      pulse.opacity = breathing ? 0.55 * (1 - k) : s === "awaited" ? 0.5 : 0;
      p.pulse.scale.setScalar(1 + k * 1.3);
      p.cross.visible = s === "stopped" || s === "failed";
      if (p.flag && !still) {
        const pos = p.flag.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = (i % 11) / 10;
          pos.setZ(i, Math.sin(t * 3.2 - x * 4) * 0.045 * x);
        }
        pos.needsUpdate = true;
      }
    }
  }

  /** A lamp's look: dark glass, a slow breath while awaited, and a springy pop with a halo when it lights. */
  private lightLamp(entry: PinEntry, state: PinState, lit: boolean, override: THREE.Color | null, fade: number, t: number): void {
    const p = entry.parts;
    const still = this.opts.reducedMotion;
    const lamp = p.lamp as THREE.MeshStandardMaterial;
    const awaited = state === "awaited";
    const breath = awaited && !still ? 0.5 + 0.5 * Math.sin(t * 1.1 + entry.parts.group.position.x) : awaited ? 0.5 : 0;
    const pop = lit && !still ? easeOutBack(Math.min(1, Math.max(0, (t - entry.since) / 0.6))) : 1;
    const shown = Math.min(1, Math.max(0, pop));
    const tone = override ?? (state === "stopped" || state === "failed" ? this.colors.north : this.colors.brass);
    const soft = this.paletteDark ? 1 : 0.72;
    lamp.opacity = fade;
    lamp.emissive.copy(tone);
    lamp.emissiveIntensity = lit ? 1.6 : 0.2 + 0.4 * breath;
    p.lampMesh?.scale.setScalar(lit ? 0.8 + 0.2 * pop : 1);
    if (p.glow) {
      const m = p.glow.material as THREE.SpriteMaterial;
      m.color.copy(tone);
      m.opacity = (lit ? (override ? 0.85 : state === "done" ? 0.5 : 0.7) * shown : awaited ? 0.08 + 0.16 * breath : 0) * soft;
      p.glow.scale.setScalar(p.glowSize * (lit ? 0.55 + 0.45 * pop : 0.8 + 0.2 * breath));
    }
    if (p.core) {
      (p.core.material as THREE.SpriteMaterial).opacity = lit ? 0.9 * shown * soft : 0;
      p.core.scale.setScalar(p.coreSize * (lit ? pop : 0.01));
    }
    if (p.pool) {
      const m = p.pool.material as THREE.MeshBasicMaterial;
      m.color.copy(tone);
      m.opacity = lit ? 0.3 * shown * soft : awaited ? 0.06 * breath : 0;
    }
  }

  // ── the boat ─────────────────────────────────────────────────────────────────
  private placeBoatAtStart(): void {
    this.boatPath = null;
    this.boatS = 0;
    this.boat.group.position.copy(this.dock());
    this.boat.group.rotation.set(0, this.frame === "wide" ? 0 : -Math.PI / 2, 0);
  }

  /** The boat's mooring before the first node: just off the start of the course. */
  private dock(): THREE.Vector3 {
    return this.world(POSITIONS.route as ChartPoint).add(this.frame === "wide" ? new THREE.Vector3(-1.1, 0, 0.15) : new THREE.Vector3(0.15, 0, -1.1));
  }

  /** The boat follows the chain of roads the notice took; a longer chain keeps the distance already sailed. */
  private setCourse(course: NodeName[], fresh: boolean): void {
    const same = course.length === this.boatCourse.length && course.every((n, i) => n === this.boatCourse[i]);
    if (same && this.boatPath) return;
    const extends_ = !fresh && this.boatPath !== null && this.boatCourse.every((n, i) => course[i] === n);
    this.boatCourse = course;
    if (course.length === 0) return this.placeBoatAtStart();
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
    const kept = extends_ ? this.boatS : 0;
    this.boatPath = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const L = this.boatPath.getLength();
    this.boatS = this.opts.reducedMotion ? L : Math.min(kept, L);
  }

  private tickBoat(t: number, dt: number): boolean {
    const still = this.opts.reducedMotion;
    let moving = false;
    if (this.boatPath) {
      const L = this.boatPath.getLength();
      const gap = L - this.boatS;
      if (gap > 0.001) {
        // Once the run is over the boat makes harbour within ARRIVE_S, however long the exit road is.
        // A steady speed fixed when the run ends: the rest of the course over ARRIVE_S.
        if (this.model?.phase === "running") this.hurry = 0;
        else if (this.hurry === 0) this.hurry = gap / ARRIVE_S;
        const hurry = this.hurry;
        this.boatS += Math.min(gap, Math.max(0.6, hurry, Math.min(BOAT_SPEED, gap * 2.4)) * dt);
        moving = true;
      }
      const u = Math.min(1, this.boatS / Math.max(L, 1e-6));
      const p = this.boatPath.getPointAt(u);
      const tan = this.boatPath.getTangentAt(Math.min(u, 0.999));
      this.boat.group.position.set(p.x, 0, p.z);
      const yaw = Math.atan2(-tan.z, tan.x);
      this.boat.group.rotation.y += shortAngle(this.boat.group.rotation.y, yaw) * Math.min(1, dt * 6);
      if (moving && !still && t - this.wakeAt > 0.2) {
        this.wakeAt = t;
        this.ripple(this.tmp.set(p.x - tan.x * 0.45, 0, p.z - tan.z * 0.45), this.colors.ink, 0.34, 0.9, 0.2);
      }
    }
    const bob = still ? 0 : Math.sin(t * 1.7) * 0.025;
    this.boat.group.position.y = 0.02 + bob;
    this.boat.group.rotation.x = still ? 0 : Math.sin(t * 1.3) * 0.05;
    this.boat.group.rotation.z = still ? 0 : Math.sin(t * 1.1 + 1) * 0.035;
    this.boatShadow.position.set(this.boat.group.position.x + 0.08, 0.005, this.boat.group.position.z + 0.06);
    return moving;
  }

  // ── frame loop ───────────────────────────────────────────────────────────────
  private readonly onPointer = (e: PointerEvent): void => {
    const r = this.host.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  };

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
    const gap = this.boatPath ? this.boatPath.getLength() - this.boatS : 0;
    let inking = false;
    for (const e of this.roads.values()) if (e.startAt !== null && t - e.startAt < DRAW_SECONDS) inking = true;
    const still = this.opts.reducedMotion;
    // The camera rides with the boat while the run goes on and until the boat is in; then it rises to the overview.
    const chase = this.voyage && (this.model?.phase === "running" || gap > 0.05);
    if (this.voyage && !chase) this.voyage = false;
    this.setView(chase ? "chase" : "overview");
    const urgent = this.dirty || chase || gap > 0.001 || inking || this.ripples.length > 0 || this.model?.phase === "running";
    const aim = chase ? this.chaseSpot(this.aim, t, gap) : still ? this.home : this.aim.set(this.home.x + this.pointer.x * POINTER_PARALLAX.x, this.home.y - this.pointer.y * POINTER_PARALLAX.y, this.home.z);
    const gazeAim = chase ? this.chaseGaze(this.gazeAim) : this.look;
    const fovAim = chase ? CHASE.fov : OVERVIEW_FOV;
    // A chart at rest (camera settled, no lamp breathing) is not drawn again until something moves.
    const settled = this.camera.position.distanceToSquared(aim) < 1e-6 && this.gaze.distanceToSquared(gazeAim) < 1e-6 && Math.abs(this.camera.fov - fovAim) < 0.01;
    const breathing = !still && Boolean(this.model?.pins.some((p) => p.state === "waiting" || p.state === "awaited"));
    if (t - this.lastDraw < (urgent ? BUSY_FRAME_S : IDLE_FRAME_S)) return;
    if (!urgent && settled && !breathing) return;
    const dt = this.lastDraw < 0 ? 0 : Math.min(0.1, t - this.lastDraw);
    this.lastDraw = t;
    this.dirty = false;

    for (const entry of this.roads.values()) {
      const u = entry.inkMat.uniforms.uReveal as THREE.IUniform;
      u.value = entry.startAt === null ? 0 : Math.min(1, Math.max(0, (t - entry.startAt) / DRAW_SECONDS));
    }
    this.tickPins(t);
    this.tickBoat(t, dt);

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

    if (still) {
      this.camera.position.copy(this.home);
      this.gaze.copy(this.look);
    } else {
      const k = 1 - Math.exp(-dt * (chase ? 2.6 : 2.2));
      this.camera.position.lerp(aim, k);
      this.gaze.lerp(gazeAim, 1 - Math.exp(-dt * 3.2));
      const haze = this.chartMat.uniforms.uHaze as THREE.IUniform<number>;
      haze.value += ((chase ? 1 : 0) - haze.value) * k;
      this.fog.near = 400 + (12 - 400) * haze.value;
      this.fog.far = 500 + (44 - 500) * haze.value;
      const fov = this.camera.fov + (fovAim - this.camera.fov) * k;
      if (Math.abs(fov - this.camera.fov) > 1e-3) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
    }
    this.camera.lookAt(this.gaze);

    this.renderer.render(this.scene, this.camera);
    this.placeAnchors();
  };

  /** The boat's heading on the chart (unit, horizontal), from the yaw it eases towards. */
  private heading(out: THREE.Vector3): THREE.Vector3 {
    const yaw = this.boat.group.rotation.y;
    return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  /** Behind and above the boat; while it waits for an agent the camera swings slowly around it. */
  private chaseSpot(out: THREE.Vector3, t: number, gap: number): THREE.Vector3 {
    const swing = gap < 0.05 ? Math.sin(t * 0.35) * CHASE.swing : 0;
    const back = this.heading(this.dir).applyAxisAngle(UP, swing);
    return out.copy(this.boat.group.position).addScaledVector(back, -CHASE.back).setY(CHASE.up);
  }

  private chaseGaze(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.boat.group.position).addScaledVector(this.heading(this.dir), CHASE.ahead).setY(0.3);
  }

  /** `data-view` on the frame: the page hides the overview's furniture and holds the stamp while in the chase. */
  private setView(view: "overview" | "chase"): void {
    if (view === this.view && this.host.dataset.view === view) return;
    this.view = view;
    this.host.dataset.view = view;
  }

  /** Find the elements to move, once per model: their chart point is read from their attributes here, not per frame. */
  private collectAnchors(): void {
    const next: Anchor[] = [];
    const seen = new Set<Element>();
    for (const el of this.overlay.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const kind = el.dataset.anchor as Anchor["kind"] | undefined;
      if (kind !== "stage" && kind !== "node" && kind !== "stamp" && kind !== "crew") continue;
      let at: ChartPoint | undefined;
      const node = el.dataset.node;
      if (kind === "stage") at = stageAnchor(el.dataset.stage as StageKey, false);
      else if (kind === "stamp" && node) at = node === HARBOUR ? STAMP_SEA : { u: (POSITIONS[node] as ChartPoint | undefined)?.u ?? STAMP_SEA.u, v: STAMP_SEA.v };
      else if (node) at = POSITIONS[node];
      if (!at) continue;
      seen.add(el);
      let a = this.anchorOf.get(el);
      if (!a) {
        a = { el, kind, stage: (el.dataset.stage as StageKey | undefined) ?? null, at, lift: kind === "crew" ? 0.75 : 0, w: 0, beside: false, tf: "", vis: "", op: "", lifted: 0, dx: 0 };
        this.anchorOf.set(el, a);
        this.sizer.observe(el);
      }
      next.push(a);
    }
    for (const [el] of this.anchorOf) {
      if (seen.has(el)) continue;
      this.sizer.unobserve(el);
      this.anchorOf.delete(el);
    }
    this.anchors = next;
  }

  /** Keep a centred element inside the frame's padding (x is its centre); one set beside its lamp keeps its left edge in. */
  private clampX(a: Anchor, x: number): number {
    const room = this.vw - 2 * EDGE_PAD;
    if (a.beside) return Math.min(Math.max(EDGE_PAD - SIDE_OFFSET, x), this.vw - EDGE_PAD - SIDE_OFFSET - Math.min(a.w, room));
    const half = Math.min(a.w, room) / 2;
    return Math.min(Math.max(EDGE_PAD + half, x), this.vw - EDGE_PAD - half);
  }

  private write(a: Anchor, x: number, y: number, hidden: boolean): void {
    const at = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    if (a.tf !== at) {
      a.tf = at;
      a.el.style.transform = at;
    }
    const vis = hidden ? "hidden" : "";
    if (a.vis !== vis) {
      a.vis = vis;
      a.el.style.visibility = vis;
    }
  }

  /** Move each `data-anchor` element to the screen point of its node or stage. */
  private placeAnchors(): void {
    const wide = this.frame === "wide";
    this.placed.length = 0;
    for (const a of this.anchors) {
      const p = this.worldInto(this.tmp, a.at, a.lift);
      if (a.kind === "node") {
        // From the boat, only the lamps around it are named; the far ones would pile up on the horizon.
        const far = this.view === "chase" ? Math.min(1, Math.max(0, (p.distanceTo(this.camera.position) - 8) / 6)) : 0;
        const opacity = far > 0 ? (1 - far).toFixed(2) : "";
        if (a.op !== opacity) {
          a.op = opacity;
          a.el.style.opacity = opacity;
        }
      }
      const s = p.project(this.camera);
      a.beside = !wide && a.kind === "node" && a.el.dataset.node !== "reader" && a.el.dataset.node !== "materiality";
      const y = (-s.y * 0.5 + 0.5) * this.vh;
      const hidden = s.z > 1;
      if (a.kind === "stage") {
        // On a tall chart the place-names stand in the left margin, beside their stretch of the course.
        if (wide) this.placed.push({ a, x: (s.x * 0.5 + 0.5) * this.vw, y, hidden });
        else this.write(a, 18, y, hidden);
        continue;
      }
      this.write(a, this.clampX(a, (s.x * 0.5 + 0.5) * this.vw), y, hidden);
    }
    if (this.placed.length) this.layoutStages();
  }

  /**
   * One row of stage titles. Left to right, a title that would touch the one before it is lifted a tier (two at most)
   * and joined to its place by a thin leader line, so the name is always read where it belongs.
   */
  private layoutStages(): void {
    const row = this.placed.sort((m, n) => m.x - n.x);
    const right = [-Infinity, -Infinity, -Infinity];
    for (const it of row) {
      const x = this.clampX(it.a, it.x);
      const half = Math.min(it.a.w, this.vw - 2 * EDGE_PAD) / 2;
      let tier = 0;
      while (tier < MAX_TIER && x - half < (right[tier] as number) + TITLE_GAP) tier++;
      right[tier] = x + half;
      const lifted = tier * TIER_PX;
      this.write(it.a, x, it.y - lifted, it.hidden);
      const dx = Math.round(it.x - x);
      if (it.a.lifted !== lifted || it.a.dx !== dx) {
        it.a.lifted = lifted;
        it.a.dx = dx;
        it.a.el.style.setProperty("--lift", `${lifted}px`);
        it.a.el.style.setProperty("--dx", `${dx}px`);
      }
    }
  }
}

function easeOutBack(k: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

function kindOf(node: NodeName): "llm" | "code" {
  return NODE_LABELS[node].kind === "llm" ? "llm" : "code";
}

function shortAngle(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
