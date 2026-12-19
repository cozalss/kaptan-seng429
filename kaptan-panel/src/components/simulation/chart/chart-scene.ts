import * as THREE from "three";
import { NODE_LABELS, type NodeName } from "@/lib/domain";
import type { StageKey } from "../stages";
import { CHART_NODES, HARBOUR, POSITIONS, ROADS, roadPoints, STAMP_SEA, stageAnchor, type ChartPoint, type Road } from "./chart-layout";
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
const BOAT_SPEED = 5.5; // chart units per second, at most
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
  private readonly roadLayer = new THREE.Group();
  private readonly pinLayer = new THREE.Group();
  private readonly look = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly pointer = new THREE.Vector2();
  /** Where the camera looks, eased like its position, so the dive and the rise are one smooth move. */
  private readonly gaze = new THREE.Vector3();
  /** A run is watched from the boat: set when one starts, cleared once the boat is in and the camera rises again. */
  private voyage = false;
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
    (this.chartMat.uniforms.uInkAmount as THREE.IUniform).value = p.dark ? 0.3 : 0.34;
    this.buildRoads();
    this.buildPins();
    if (this.model) this.setModel(this.model);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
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
    this.blot.dispose();
    this.sky?.dispose();
    this.clock.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ── colours ──────────────────────────────────────────────────────────────────
  private readPalette(p: ChartPalette): void {
    const c = this.colors;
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
    return this.frame === "wide" ? new THREE.Vector3(p.u - MID.u, y, p.v - MID.v) : new THREE.Vector3(p.v - MID.v, y, p.u - MID.u);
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
      const plannedMat = roadMaterial(this.colors.ink, main ? 0.62 : 0.3, main ? 0.3 : 0.2, 1);
      const planned = ribbon(curve, main ? 0.055 : 0.04, plannedMat);
      planned.mesh.visible = main;
      const inkMat = roadMaterial(this.colors.brand, 0.95, 0, planned.length);
      const inked = ribbon(curve, main ? 0.1 : 0.085, inkMat);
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
    const c = { paper: this.colors.paper.clone().lerp(new THREE.Color("#ffffff"), 0.6), ink: this.colors.ink, brass: this.colors.brass, north: this.colors.north };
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
        return Math.abs(s.x) <= 0.94 && s.y <= 0.74 && s.y >= -0.9;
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
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, 0.016, at.z);
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.ripples.push({ mesh, born: this.clock.getElapsed(), life, from: 0.35, to, alpha });
  }

  private tickPins(t: number): void {
    const still = this.opts.reducedMotion;
    for (const entry of this.pins.values()) {
      const p = entry.parts;
      const s = entry.state ?? "idle";
      const fade = s === "idle" ? 0.62 : s === "ahead" ? 0.5 : s === "unreached" ? 0.3 : s === "passed" ? 0.78 : 1;
      for (const m of p.body) m.opacity = fade;
      const lit = s === "done" || s === "stopped" || s === "failed" || s === "waiting";
      const tone = this.toneOf(s);
      if (p.lamp) {
        p.lamp.opacity = fade;
        const flicker = s === "awaited" && !still ? 0.35 + 0.35 * Math.sin(t * 5 + entry.parts.group.position.x) : 0;
        p.lamp.emissive.copy(s === "stopped" || s === "failed" ? this.colors.north : this.colors.brass);
        p.lamp.emissiveIntensity = lit ? 1.6 : flicker;
      }
      if (p.glow) (p.glow.material as THREE.SpriteMaterial).opacity = lit ? (s === "done" ? 0.55 : 0.75) : 0;
      if (p.glow) (p.glow.material as THREE.SpriteMaterial).color.copy(s === "stopped" || s === "failed" ? this.colors.north : this.colors.brass);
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
        this.boatS += Math.min(gap, Math.max(0.6, Math.min(BOAT_SPEED, gap * 2.4)) * dt);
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
        this.ripple(new THREE.Vector3(p.x - tan.x * 0.45, 0, p.z - tan.z * 0.45), this.colors.ink, 0.34, 0.9, 0.2);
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
    const inking = [...this.roads.values()].some((e) => e.startAt !== null && t - e.startAt < DRAW_SECONDS);
    const still = this.opts.reducedMotion;
    // The camera rides with the boat while the run goes on and until the boat is in; then it rises to the overview.
    const chase = this.voyage && (this.model?.phase === "running" || gap > 0.05);
    if (this.voyage && !chase) this.voyage = false;
    this.setView(chase ? "chase" : "overview");
    const urgent = this.dirty || chase || gap > 0.001 || inking || this.ripples.length > 0 || this.model?.phase === "running";
    const aim = chase ? this.chaseSpot(t, gap) : still ? this.home : this.home.clone().add(new THREE.Vector3(this.pointer.x * 0.9, -this.pointer.y * 0.5, 0));
    const gazeAim = chase ? this.chaseGaze() : this.look;
    const fovAim = chase ? CHASE.fov : OVERVIEW_FOV;
    // A chart at rest (camera settled, no lamp breathing) is not drawn again until something moves.
    const settled = this.camera.position.distanceToSquared(aim) < 1e-6 && this.gaze.distanceToSquared(gazeAim) < 1e-6 && Math.abs(this.camera.fov - fovAim) < 0.01;
    const breathing = !still && Boolean(this.model?.pins.some((p) => p.state === "waiting" || p.state === "awaited"));
    if (t - this.lastDraw < (urgent ? BUSY_FRAME_S : IDLE_FRAME_S)) return;
    if (!urgent && settled && !breathing) return;
    const dt = this.lastDraw < 0 ? 0 : Math.min(0.05, t - this.lastDraw);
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
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      r.mesh.scale.setScalar(r.from + (r.to - r.from) * e);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.alpha * (1 - k);
    }

    const harbour = this.pins.get(HARBOUR);
    if (harbour?.parts.lamp && this.model?.stamp) {
      const col = this.stampColor(this.model.stamp.tone);
      harbour.parts.lamp.emissive.copy(col);
      harbour.parts.lamp.emissiveIntensity = 2;
      if (harbour.parts.glow) {
        (harbour.parts.glow.material as THREE.SpriteMaterial).color.copy(col);
        (harbour.parts.glow.material as THREE.SpriteMaterial).opacity = 0.85;
      }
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
  private heading(): THREE.Vector3 {
    const yaw = this.boat.group.rotation.y;
    return new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  /** Behind and above the boat; while it waits for an agent the camera swings slowly around it. */
  private chaseSpot(t: number, gap: number): THREE.Vector3 {
    const swing = gap < 0.05 ? Math.sin(t * 0.35) * CHASE.swing : 0;
    const back = this.heading().applyAxisAngle(UP, swing);
    return this.boat.group.position.clone().addScaledVector(back, -CHASE.back).setY(CHASE.up);
  }

  private chaseGaze(): THREE.Vector3 {
    return this.boat.group.position.clone().addScaledVector(this.heading(), CHASE.ahead).setY(0.3);
  }

  /** `data-view` on the frame: the page hides the overview's furniture and holds the stamp while in the chase. */
  private setView(view: "overview" | "chase"): void {
    if (view === this.view && this.host.dataset.view === view) return;
    this.view = view;
    this.host.dataset.view = view;
  }

  /** Move each `data-anchor` element to the screen point of its node or stage. */
  private placeAnchors(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    for (const el of this.overlay.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const kind = el.dataset.anchor;
      let p: THREE.Vector3 | null = null;
      if (kind === "stage") p = this.world(stageAnchor(el.dataset.stage as StageKey, this.frame === "wide"), 0);
      else if (kind === "boat") p = this.boat.group.position.clone().setY(0.6);
      else if (kind === "stamp" && el.dataset.node) {
        const at = el.dataset.node === HARBOUR ? STAMP_SEA : (POSITIONS[el.dataset.node] as ChartPoint | undefined);
        if (at) p = this.world(at === STAMP_SEA ? at : { u: at.u + 0.4, v: at.v + 1.7 }, 0);
      }
      else if (el.dataset.node && POSITIONS[el.dataset.node]) {
        const lift = kind === "crew" ? 0.75 : 0;
        p = this.world(POSITIONS[el.dataset.node] as ChartPoint, lift);
      }
      if (!p) continue;
      if (kind === "node") {
        // From the boat, only the lamps around it are named; the far ones would pile up on the horizon.
        const far = this.view === "chase" ? Math.min(1, Math.max(0, (p.distanceTo(this.camera.position) - 8) / 6)) : 0;
        const opacity = far > 0 ? (1 - far).toFixed(2) : "";
        if (el.style.opacity !== opacity) el.style.opacity = opacity;
      }
      const s = p.project(this.camera);
      // On a tall chart the place-names stand in the left margin, beside their stretch of the course.
      const x = kind === "stage" && this.frame === "tall" ? 18 : (s.x * 0.5 + 0.5) * w;
      const y = (-s.y * 0.5 + 0.5) * h;
      // Written only when it moved: a still chart costs the page no style work at all.
      const at = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (el.style.transform !== at) el.style.transform = at;
      const hidden = s.z > 1 ? "hidden" : "";
      if (el.style.visibility !== hidden) el.style.visibility = hidden;
    }
  }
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
