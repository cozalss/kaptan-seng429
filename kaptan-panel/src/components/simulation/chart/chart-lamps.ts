import * as THREE from "three";
import type { NodeName } from "@/lib/domain";
import { clamp01, easeOutBack } from "./chart-cinema";
import type { PinState } from "./chart-model";
import type { PinParts } from "./chart-parts";

/**
 * How a node looks from frame to frame: its body fading when not reached, its ring and pulse, the flag in the wind,
 * and a lighthouse's lamp (breath, ignition, glow, beam). Pure functions of the node's state and the scene's time.
 */
export interface PinEntry {
  node: NodeName;
  parts: PinParts;
  state: PinState | null;
  /** When the current state began (scene seconds), for one-off motion. */
  since: number;
  /** Where its beam starts its sweep, so neighbouring lighthouses do not turn in step. */
  phase: number;
}

export interface LampLook {
  t: number;
  still: boolean;
  dark: boolean;
  /** How far the beams are up (0..1): they sweep while a run is watched. */
  beamLevel: number;
  /** The landed stamp's colour, which the harbour's lamp takes; null before it lands. */
  stamp: THREE.Color | null;
  colors: Readonly<Record<"road" | "north" | "ochre" | "brass", THREE.Color>>;
}

export function isLit(state: PinState): boolean {
  return state === "done" || state === "stopped" || state === "failed" || state === "waiting";
}

export function toneOf(state: PinState, colors: LampLook["colors"]): THREE.Color {
  if (state === "stopped" || state === "failed") return colors.north;
  if (state === "waiting") return colors.ochre;
  return colors.road;
}

export function tickPin(entry: PinEntry, look: LampLook, harbour: boolean): void {
  const { t, still, colors } = look;
  const p = entry.parts;
  const s = entry.state ?? "idle";
  const fade = s === "idle" ? 0.62 : s === "ahead" ? 0.5 : s === "unreached" ? 0.3 : s === "passed" ? 0.78 : 1;
  // On paper nothing fades so far that a projector loses it.
  for (const m of p.body) m.opacity = look.dark ? fade : Math.max(fade, 0.72);
  const lit = isLit(s);
  const tone = toneOf(s, colors);
  const stamped = harbour && look.stamp !== null;
  if (p.lamp) lightLamp(entry, s, lit || stamped, stamped ? look.stamp : null, fade, look);
  if (p.dot) p.dot.visible = lit;
  const ring = p.ring.material as THREE.MeshBasicMaterial;
  ring.color.copy(tone);
  ring.opacity = lit ? 0.9 : s === "passed" ? 0.35 : 0;
  const pulse = p.pulse.material as THREE.MeshBasicMaterial;
  const breathing = (s === "awaited" || s === "waiting") && !still;
  const k = breathing ? (t * 0.8) % 1 : 0;
  pulse.color.copy(s === "waiting" ? colors.ochre : colors.road);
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

/**
 * A lamp's look: dark glass, a slow breath while awaited, and when it lights a flash (white-hot core, an anamorphic
 * streak, the halo overshooting) that eases out into a steady glow, its beam sweeping while the run is watched.
 */
function lightLamp(entry: PinEntry, state: PinState, lit: boolean, override: THREE.Color | null, fade: number, look: LampLook): void {
  const t = look.t;
  const p = entry.parts;
  const still = look.still;
  const dark = look.dark;
  const lamp = p.lamp as THREE.MeshStandardMaterial;
  const awaited = state === "awaited";
  const breath = awaited && !still ? 0.5 + 0.5 * Math.sin(t * 1.1 + entry.parts.group.position.x) : awaited ? 0.5 : 0;
  const age = t - entry.since;
  const pop = lit && !still ? easeOutBack(clamp01(age / 0.6)) : 1;
  const shown = clamp01(pop);
  const flash = lit && !still ? Math.exp(-Math.max(0, age) * 5) : 0;
  const tone = override ?? (state === "stopped" || state === "failed" ? look.colors.north : look.colors.brass);
  // On paper a stamp-tinted harbour glow is dark ink: kept light so it never reads as a smudge.
  const soft = dark ? 1 : override ? 0.45 : 0.8;
  lamp.opacity = Math.max(fade, dark ? 0 : 0.8);
  lamp.emissive.copy(tone);
  lamp.emissiveIntensity = lit ? 1.6 + 3 * flash : 0.2 + 0.4 * breath;
  p.lampMesh?.scale.setScalar(lit ? 0.8 + 0.2 * pop : 1);
  if (p.glow) {
    const m = p.glow.material as THREE.SpriteMaterial;
    m.color.copy(tone);
    const steady = lit ? (override ? (dark ? 0.55 : 0.85) : state === "done" ? 0.5 : 0.7) * shown : awaited ? 0.08 + 0.16 * breath : 0;
    m.opacity = Math.min(1, (steady + 0.5 * flash) * soft);
    p.glow.scale.setScalar(p.glowSize * (lit ? 0.55 + 0.45 * pop + 0.5 * flash : 0.8 + 0.2 * breath));
  }
  if (p.core) {
    (p.core.material as THREE.SpriteMaterial).opacity = lit ? Math.min(1, 0.9 * shown + flash) * soft : 0;
    p.core.scale.setScalar(p.coreSize * (lit ? pop + 2.2 * flash : 0.01));
  }
  if (p.flare) {
    (p.flare.material as THREE.SpriteMaterial).opacity = flash * (dark ? 0.9 : 0.6);
    p.flare.scale.set(p.flareSize * (0.5 + 0.9 * (1 - flash)), p.flare.scale.y, 1);
    p.flare.visible = flash > 0.01;
  }
  if (p.pool) {
    const m = p.pool.material as THREE.MeshBasicMaterial;
    m.color.copy(tone);
    m.opacity = lit ? (0.3 * shown + 0.25 * flash) * (dark ? 1 : 0.6) : awaited ? 0.06 * breath : 0;
  }
  if (p.beam && p.beamMat) {
    const a = lit ? look.beamLevel * shown : 0;
    p.beam.visible = a > 0.004;
    (p.beamMat.uniforms.uOpacity as THREE.IUniform).value = a * (dark ? 0.34 : 0.2);
    p.beam.rotation.y = entry.phase + t * 0.7;
  }
}
