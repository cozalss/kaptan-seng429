import * as THREE from "three";
import type { NodeName } from "@/lib/domain";
import { paperBoat, shadowBlot } from "./chart-parts";

/** Chart units per second, at most, while the run goes on. */
const BOAT_SPEED = 5.5;
/** Seconds the boat takes, at most, to sail the rest of its course once the run has ended. */
const ARRIVE_S = 3.0;

/**
 * The paper boat (the notice) and its sailing: it follows the chain of roads the notice took, keeping the distance
 * already sailed when the chain grows, bobs on the paper and leaves a wake through `onWake`.
 */
export class Sailing {
  readonly boat: ReturnType<typeof paperBoat>;
  readonly shadow: THREE.Mesh;
  private path: THREE.CatmullRomCurve3 | null = null;
  private course: NodeName[] = [];
  private s = 0;
  /** The boat's speed once the run is over (0 while it runs). */
  private hurry = 0;
  private wakeAt = 0;
  /** How fast the boat is turning (radians a second), for the chase camera's bank. */
  yawRate = 0;

  constructor(
    pennant: THREE.Color,
    blot: THREE.Texture,
    private readonly still: boolean,
  ) {
    this.boat = paperBoat(new THREE.Color("#f7f5ef"), pennant);
    this.boat.group.scale.setScalar(1.35);
    this.shadow = shadowBlot(blot, 0.8, 0.4);
  }

  get group(): THREE.Group {
    return this.boat.group;
  }

  /** How much of the course is still to sail. */
  get gap(): number {
    return this.path ? this.path.getLength() - this.s : 0;
  }

  get sailing(): boolean {
    return this.course.length > 0;
  }

  /** Moored before the first node, bow along the course. */
  moor(at: THREE.Vector3, yaw: number): void {
    this.path = null;
    this.course = [];
    this.s = 0;
    this.boat.group.position.copy(at);
    this.boat.group.rotation.set(0, yaw, 0);
  }

  /** Forget the course so the next `follow` lays it afresh (a new frame shape). */
  forget(): void {
    this.course = [];
  }

  /** Sail the chain `course`; `points` lays its line. A longer chain keeps the distance already sailed. */
  follow(course: NodeName[], fresh: boolean, points: () => THREE.Vector3[]): boolean {
    const same = course.length === this.course.length && course.every((n, i) => n === this.course[i]);
    if (same && this.path) return false;
    const extends_ = !fresh && this.path !== null && this.course.every((n, i) => course[i] === n);
    this.course = course;
    if (course.length === 0) return true;
    const kept = extends_ ? this.s : 0;
    this.path = new THREE.CatmullRomCurve3(points(), false, "centripetal");
    const L = this.path.getLength();
    this.s = this.still ? L : Math.min(kept, L);
    return false;
  }

  tick(t: number, dt: number, running: boolean, onWake: (at: THREE.Vector3) => void): void {
    const g = this.boat.group;
    if (this.path) {
      const L = this.path.getLength();
      const gap = L - this.s;
      let moving = false;
      if (gap > 0.001) {
        // Once the run is over the boat makes harbour within ARRIVE_S, however long the exit road is:
        // a steady speed fixed when the run ends, the rest of the course over ARRIVE_S.
        if (running) this.hurry = 0;
        else if (this.hurry === 0) this.hurry = gap / ARRIVE_S;
        this.s += Math.min(gap, Math.max(0.6, this.hurry, Math.min(BOAT_SPEED, gap * 2.4)) * dt);
        moving = true;
      }
      const u = Math.min(1, this.s / Math.max(L, 1e-6));
      const p = this.path.getPointAt(u);
      const tan = this.path.getTangentAt(Math.min(u, 0.999));
      g.position.set(p.x, 0, p.z);
      const turn = shortAngle(g.rotation.y, Math.atan2(-tan.z, tan.x)) * Math.min(1, dt * 6);
      g.rotation.y += turn;
      this.yawRate = dt > 0 ? turn / dt : 0;
      if (moving && !this.still && t - this.wakeAt > 0.2) {
        this.wakeAt = t;
        onWake(new THREE.Vector3(p.x - tan.x * 0.45, 0, p.z - tan.z * 0.45));
      }
    }
    g.position.y = 0.02 + (this.still ? 0 : Math.sin(t * 1.7) * 0.025);
    g.rotation.x = this.still ? 0 : Math.sin(t * 1.3) * 0.05;
    g.rotation.z = this.still ? 0 : Math.sin(t * 1.1 + 1) * 0.035;
    this.shadow.position.set(g.position.x + 0.08, 0.005, g.position.z + 0.06);
  }
}

function shortAngle(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
