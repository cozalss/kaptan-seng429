import * as THREE from "three";

/**
 * The chart's camera work and one-off effects, kept apart from the scene: a scripted move (the establishing shot on
 * first view, the crane back over the chart when the boat is in), the stamp's impact shake and its splash of ink.
 * Each reports whether it still moves, so the scene's frame governor can let the loop sleep the moment all are still.
 */

export const clamp01 = (k: number): number => Math.min(1, Math.max(0, k));
export const easeInOutCubic = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const easeOutCubic = (k: number): number => 1 - Math.pow(1 - k, 3);
export const easeOutExpo = (k: number): number => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k));
export function easeOutBack(k: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

export interface Pose {
  pos: THREE.Vector3;
  gaze: THREE.Vector3;
  fov: number;
}

export function pose(pos = new THREE.Vector3(), gaze = new THREE.Vector3(), fov = 32): Pose {
  return { pos, gaze, fov };
}

/**
 * `intro`: the establishing shot, from high and wide down to the overview. `crane`: from the boat back up over the
 * chart, rising a little above the straight line so it reads as a crane, the gaze tipping down first.
 * `settle`: a short ease to the overview (an intro cut short by the person).
 */
export type ShotKind = "intro" | "crane" | "settle";

export const SHOT_SECONDS: Readonly<Record<ShotKind, number>> = { intro: 2.6, crane: 2.4, settle: 0.5 };

export class Shot {
  readonly from: Pose;

  constructor(
    readonly kind: ShotKind,
    from: Pose,
    readonly t0: number,
    readonly lift = 0,
  ) {
    this.from = pose(from.pos.clone(), from.gaze.clone(), from.fov);
  }

  get seconds(): number {
    return SHOT_SECONDS[this.kind];
  }

  /** The pose at `t` on the way to `to` (which may move under the shot, e.g. on a resize); returns progress 0..1. */
  at(t: number, to: Pose, out: Pose): number {
    const k = clamp01((t - this.t0) / this.seconds);
    const e = this.kind === "settle" ? easeOutCubic(k) : easeInOutCubic(k);
    out.pos.lerpVectors(this.from.pos, to.pos, e);
    out.pos.y += Math.sin(Math.PI * e) * this.lift;
    const g = this.kind === "crane" ? easeOutCubic(clamp01(k * 1.3)) : e;
    out.gaze.lerpVectors(this.from.gaze, to.gaze, g);
    out.fov = this.from.fov + (to.fov - this.from.fov) * e;
    return k;
  }
}

/** Where the establishing shot starts: higher, further back and swung a little round the overview's centre. */
export function introPose(home: THREE.Vector3, look: THREE.Vector3, out: Pose): Pose {
  const off = home.clone().sub(look);
  const dist = off.length();
  off.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.32);
  const flat = Math.hypot(off.x, off.z);
  const tilt = Math.min(1.42, Math.atan2(off.y, flat) + 0.3);
  const yaw = Math.atan2(off.x, off.z);
  const d = dist * 1.55;
  out.pos.set(Math.sin(yaw) * Math.cos(tilt) * d, Math.sin(tilt) * d, Math.cos(yaw) * Math.cos(tilt) * d).add(look);
  out.gaze.copy(look).add(new THREE.Vector3(1.5, 0, -1.2));
  out.fov = 38;
  return out;
}

/** A short decaying shake of the camera's aim: the stamp coming down on the table. */
export class Shake {
  private t0 = -1;
  private amp = 0;
  private static readonly SECONDS = 0.5;

  start(t: number, amp: number): void {
    this.t0 = t;
    this.amp = amp;
  }

  get active(): boolean {
    return this.t0 >= 0;
  }

  /** Applied after lookAt; returns whether it still moves. */
  apply(cam: THREE.Camera, t: number): boolean {
    if (this.t0 < 0) return false;
    const k = (t - this.t0) / Shake.SECONDS;
    if (k >= 1) {
      this.t0 = -1;
      return false;
    }
    const d = this.amp * Math.pow(1 - k, 2.2);
    const s = t - this.t0;
    cam.rotateX(Math.sin(s * 71) * d);
    cam.rotateY(Math.sin(s * 53 + 1.3) * d * 0.7);
    cam.rotateZ(Math.sin(s * 37 + 2.1) * d * 0.5);
    return true;
  }
}

const DROPS = 16;
/** Deterministic scatter, so every stamp splashes alike and nothing depends on Math.random. */
function scatter(i: number): { a: number; r: number; s: number } {
  const h = (n: number) => {
    const x = Math.sin(n * 127.1 + i * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return { a: (i / DROPS) * Math.PI * 2 + (h(1) - 0.5) * 0.7, r: 1.5 + h(2) * 1.9, s: 0.05 + Math.pow(h(3), 2) * 0.16 };
}

/**
 * The ink thrown off when the stamp lands: a stain that bleeds out under it and drops flung around it, which then
 * stay on the paper (still, so the loop can sleep) until the next run clears them.
 */
export class InkSplash {
  readonly group = new THREE.Group();
  private readonly stain: THREE.Mesh;
  private readonly stainMat: THREE.MeshBasicMaterial;
  private readonly dropMat: THREE.MeshBasicMaterial;
  private readonly drops: THREE.Mesh[] = [];
  private readonly dropGeo = new THREE.CircleGeometry(1, 20);
  private born = -1;
  private static readonly SECONDS = 0.75;

  constructor(blot: THREE.Texture) {
    this.stainMat = new THREE.MeshBasicMaterial({ map: blot, transparent: true, opacity: 0, depthWrite: false });
    this.stain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.stainMat);
    this.stain.rotation.x = -Math.PI / 2;
    this.stain.position.y = 0.007;
    this.stain.renderOrder = 1;
    this.dropMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < DROPS; i++) {
      const m = new THREE.Mesh(this.dropGeo, this.dropMat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.008;
      m.renderOrder = 1;
      this.drops.push(m);
    }
    this.group.add(this.stain, ...this.drops);
    this.group.visible = false;
  }

  /** `settled` lays the ink down at once (reduced motion). */
  burst(at: THREE.Vector3, color: THREE.Color, t: number, settled: boolean): void {
    this.group.position.set(at.x, 0, at.z);
    this.stainMat.color.copy(color);
    this.dropMat.color.copy(color);
    this.born = settled ? t - 99 : t;
    this.group.visible = true;
    this.tick(t);
  }

  clear(): void {
    this.born = -1;
    this.group.visible = false;
  }

  /** Returns whether the ink is still running. */
  tick(t: number): boolean {
    if (this.born < 0) return false;
    const k = clamp01((t - this.born) / InkSplash.SECONDS);
    const e = easeOutExpo(k);
    // The plane lies flat, so its own y runs across the chart: a wide, low stain like the stamp above it.
    this.stain.scale.set(1.2 + 5.4 * e, 0.8 + 2.6 * e, 1);
    this.stainMat.opacity = 0.16 + 0.3 * (1 - e);
    this.dropMat.opacity = 0.75 * (0.55 + 0.45 * (1 - k));
    this.drops.forEach((m, i) => {
      const { a, r, s } = scatter(i);
      const fly = easeOutCubic(clamp01(k * 1.4 - (i % 4) * 0.05));
      m.position.x = Math.cos(a) * r * 1.5 * fly;
      m.position.z = Math.sin(a) * r * 0.75 * fly;
      m.scale.setScalar(s * (0.3 + 0.7 * fly));
    });
    return k < 1;
  }

  dispose(): void {
    this.dropGeo.dispose();
    this.stain.geometry.dispose();
    this.stainMat.dispose();
    this.dropMat.dispose();
  }
}
