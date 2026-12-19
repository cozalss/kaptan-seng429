import * as THREE from "three";

/** Room a point needs around it on screen (px): left, right, top, bottom. */
export type Pads = readonly [left: number, right: number, top: number, bottom: number];

export interface FitPoint {
  p: THREE.Vector3;
  pads: Pads;
}

export interface FitFrame {
  vw: number;
  vh: number;
  aspect: number;
  fov: number;
  /** Radians above the horizon the overview looks down from. */
  tilt: number;
  /** Space the frame's furniture takes at its top and foot, and the side margin (px). */
  top: number;
  bottom: number;
  side: number;
}

/**
 * The overview camera: it backs off along its view direction until every point (with the room its label needs) fits
 * between the frame's furniture, then the picture is centred in the space left; twice, as centring changes the fit.
 * Measured with a probe camera, so it never moves the real one.
 */
export function fitOverview(pts: readonly FitPoint[], f: FitFrame): { home: THREE.Vector3; look: THREE.Vector3 } {
  const probe = new THREE.PerspectiveCamera(f.fov, f.aspect, 0.1, 400);
  const center = new THREE.Box3().setFromPoints(pts.map((x) => x.p)).getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(0, Math.sin(f.tilt), Math.cos(f.tilt));
  const lim = { top: 1 - (2 * f.top) / f.vh, bottom: -1 + (2 * f.bottom) / f.vh, side: 1 - (2 * f.side) / f.vw };
  const s = new THREE.Vector3();
  const extent = (d: number, c: THREE.Vector3) => {
    probe.position.copy(c).addScaledVector(dir, d);
    probe.lookAt(c);
    probe.updateMatrixWorld();
    const e = { l: Infinity, r: -Infinity, b: Infinity, t: -Infinity };
    for (const { p, pads } of pts) {
      s.copy(p).project(probe);
      e.l = Math.min(e.l, s.x - (2 * pads[0]) / f.vw);
      e.r = Math.max(e.r, s.x + (2 * pads[1]) / f.vw);
      e.t = Math.max(e.t, s.y + (2 * pads[2]) / f.vh);
      e.b = Math.min(e.b, s.y - (2 * pads[3]) / f.vh);
    }
    return e;
  };
  const search = (c: THREE.Vector3) => {
    let lo = 4;
    let hi = 260;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      const e = extent(d, c);
      if (e.t - e.b <= lim.top - lim.bottom && e.r - e.l <= 2 * lim.side) hi = d;
      else lo = d;
    }
    return hi;
  };
  let d = search(center);
  for (let pass = 0; pass < 2; pass++) {
    const e = extent(d, center);
    const halfH = d * Math.tan(THREE.MathUtils.degToRad(f.fov / 2));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(probe.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(probe.quaternion);
    center.addScaledVector(up, ((e.t + e.b) / 2 - (lim.top + lim.bottom) / 2) * halfH);
    center.addScaledVector(right, ((e.r + e.l) / 2) * halfH * f.aspect);
    d = search(center);
  }
  return { home: center.clone().addScaledVector(dir, d), look: center };
}
