import * as THREE from "three";
import type { StageKey } from "../stages";
import { clamp01 } from "./chart-cinema";
import { POSITIONS, stageAnchor, stampPoint, type ChartPoint } from "./chart-layout";

/**
 * The screen's own DOM laid over the chart: every element marked `data-anchor` (a chapter mark, a node's name, the
 * crew card, the stamp) is moved to the screen point of what it belongs to. Chart points are read from attributes once
 * per model and widths come from a ResizeObserver, so a frame only projects points and writes changed transforms.
 */

type Kind = "stage" | "node" | "stamp" | "crew";

interface Anchor {
  el: HTMLElement;
  kind: Kind;
  at: ChartPoint;
  lift: number;
  /** Own size in px, kept up to date by a ResizeObserver (never read per frame). */
  w: number;
  h: number;
  /** Set beside the lamp (tall chart) instead of centred on it. */
  beside: boolean;
  tf: string;
  vis: string;
  op: string;
}

export interface AnchorView {
  camera: THREE.Camera;
  vw: number;
  vh: number;
  wide: boolean;
  chase: boolean;
  /** Room the frame's furniture takes at its foot (px). */
  bottom: number;
  /** Chart point to world space for the current frame (wide or tall). */
  worldInto: (out: THREE.Vector3, p: ChartPoint, y: number) => THREE.Vector3;
}

/** Labels keep this far from the frame's edge; a name beside its lamp starts this far right of it. */
const EDGE_PAD = 14;
const SIDE_OFFSET = 16;
const MARK_X_TALL = 22;
/** A wide chart's chapter marks stand in one row this far (px, to the mark's centre) above the highest lamp or name. */
const MARK_ROW_GAP = 34;
/** How high a node's lamp or flag stands (world units), and how far a name above it is lifted (px, chart.css --lift). */
function lampHeight(el: HTMLElement): number {
  if (el.dataset.node === "record") return 1.2;
  return el.dataset.kind === "llm" ? 0.92 : el.dataset.kind === "human" ? 1.05 : 0.12;
}
function labelLift(el: HTMLElement): number {
  return el.dataset.kind === "llm" || el.dataset.kind === "human" || el.dataset.node === "record" ? 48 : 24;
}

export class AnchorLayer {
  private anchors: Anchor[] = [];
  private readonly anchorOf = new Map<Element, Anchor>();
  private readonly sizer: ResizeObserver;
  private readonly tmp = new THREE.Vector3();
  private readonly onCourse: ChartPoint = { u: 0, v: -0.6 };
  private tall = false;

  constructor(
    private readonly overlay: HTMLElement,
    onResize: () => void,
  ) {
    this.sizer = new ResizeObserver((entries) => {
      for (const e of entries) {
        const a = this.anchorOf.get(e.target);
        if (a) {
          a.w = (e.target as HTMLElement).offsetWidth;
          a.h = (e.target as HTMLElement).offsetHeight;
        }
      }
      onResize();
    });
  }

  dispose(): void {
    this.sizer.disconnect();
  }

  /** Find the elements to move, once per model: their chart point is read from their attributes here, not per frame. */
  collect(tall: boolean): void {
    if (tall !== this.tall) {
      // The stamp's point depends on the frame: re-read every anchor.
      this.tall = tall;
      this.anchorOf.clear();
      this.sizer.disconnect();
    }
    const next: Anchor[] = [];
    const seen = new Set<Element>();
    for (const el of this.overlay.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const kind = el.dataset.anchor as Kind | undefined;
      if (kind !== "stage" && kind !== "node" && kind !== "stamp" && kind !== "crew") continue;
      const node = el.dataset.node;
      let at: ChartPoint | undefined;
      if (kind === "stage") at = stageAnchor(el.dataset.stage as StageKey);
      else if (kind === "stamp" && node) at = stampPoint(node, this.tall);
      else if (node) at = POSITIONS[node];
      if (!at) continue;
      seen.add(el);
      let a = this.anchorOf.get(el);
      if (!a) {
        a = { el, kind, at, lift: kind === "crew" ? 0.75 : 0, w: el.offsetWidth, h: el.offsetHeight, beside: false, tf: "", vis: "", op: "" };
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

  /** Move each anchored element to the screen point of its node, stage or stamp. */
  place(v: AnchorView): void {
    let top = Infinity;
    for (const a of this.anchors) {
      const p = v.worldInto(this.tmp, a.at, a.lift);
      if (a.kind === "node") {
        // From the boat, only the lamps around it are named; the far ones would pile up on the horizon.
        const far = v.chase ? clamp01((p.distanceTo((v.camera as THREE.PerspectiveCamera).position) - 8) / 6) : 0;
        const opacity = far > 0 ? (1 - far).toFixed(2) : "";
        if (a.op !== opacity) {
          a.op = opacity;
          a.el.style.opacity = opacity;
        }
      }
      const s = p.project(v.camera);
      // From the boat a name whose lamp is out of the picture is hidden, not pinned to the frame's edge.
      const hidden = s.z > 1 || (v.chase && a.kind === "node" && Math.abs(s.x) > 1.02);
      const y = (-s.y * 0.5 + 0.5) * v.vh;
      if (a.kind === "node" && v.wide && !hidden) top = Math.min(top, this.nodeTop(a, v, y));
      a.beside = !v.wide && a.kind === "node" && a.el.dataset.node !== "reader" && a.el.dataset.node !== "materiality";
      // On a tall chart the chapter marks stand in the left margin, level with their stretch of the course.
      if (a.kind === "stage" && !v.wide) {
        this.write(a, MARK_X_TALL, y, hidden);
        continue;
      }
      // A wide chart's marks wait for the nodes: their row is set over the highest lamp or name, below.
      if (a.kind === "stage") continue;
      // The stamp of a broken run stays clear of the chapters' band at the foot of the frame.
      const yy = a.kind === "stamp" ? Math.min(y, v.vh - v.bottom - a.h / 2 - 8) : y;
      this.write(a, this.clampX(a, (s.x * 0.5 + 0.5) * v.vw, v.vw), yy, hidden);
    }
    if (!v.wide) return;
    const row = Number.isFinite(top) ? top - MARK_ROW_GAP : v.vh * 0.2;
    for (const a of this.anchors) {
      if (a.kind !== "stage") continue;
      // Its x is read on the course itself, so the mark stands straight over its stretch whatever the perspective.
      this.onCourse.u = a.at.u;
      const s = v.worldInto(this.tmp, this.onCourse, 0).project(v.camera);
      this.write(a, this.clampX(a, (s.x * 0.5 + 0.5) * v.vw, v.vw), row, s.z > 1);
    }
  }

  /** The top of a node on screen: its lamp's top, or its name's when the name stands above it. */
  private nodeTop(a: Anchor, v: AnchorView, groundY: number): number {
    const lamp = v.worldInto(this.tmp, a.at, lampHeight(a.el)).project(v.camera);
    const lampTop = (-lamp.y * 0.5 + 0.5) * v.vh;
    return a.el.dataset.side === "above" ? Math.min(lampTop, groundY - labelLift(a.el) - a.h) : lampTop;
  }

  /** Keep a centred element inside the frame's padding (x is its centre); one set beside its lamp keeps its left edge in. */
  private clampX(a: Anchor, x: number, vw: number): number {
    if (a.kind === "node" && a.el.dataset.side === "left" && !a.beside) return x;
    const room = vw - 2 * EDGE_PAD;
    if (a.beside) return Math.min(Math.max(EDGE_PAD - SIDE_OFFSET, x), vw - EDGE_PAD - SIDE_OFFSET - Math.min(a.w, room));
    const half = Math.min(a.w, room) / 2;
    return Math.min(Math.max(EDGE_PAD + half, x), vw - EDGE_PAD - half);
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
}
