import type { SandPool } from "../../core/sandPool";

/*
 * Kicked-up sand for footsteps, digging and worm sign, launched into the shared sand pool (ctx.sand). Sizes and speeds
 * scale with the feature's size, so a print far away throws the same spray on screen as one up close.
 */

const GRAIN = 0;
const DUST = 1;

/** Grains per call are multiplied by this (the tier's particleScale). */
export type KickScale = number;

const r = (a: number, b: number) => a + Math.random() * (b - a);

/** A footstep: a few grains flicked back off the toe and a faint puff. `L` is the print length. */
export function kickStep(sand: SandPool, t: number, x: number, y: number, z: number, heading: number, L: number, scale: KickScale) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const n = Math.max(1, Math.round(r(4, 7) * scale));
  const v = L * 0.9;
  // The toe end of the print.
  const tx = x + c * L * 0.35;
  const tz = z + s * L * 0.35;
  for (let i = 0; i < n; i++) {
    const back = r(0.3, 1.1) * v;
    const side = r(-0.45, 0.45) * v;
    sand.emit(t + r(0, 0.05), tx + r(-0.15, 0.15) * L, y + 0.05 * L, tz + r(-0.15, 0.15) * L, -c * back - s * side, r(0.6, 1.5) * v, -s * back + c * side, r(0.45, 0.8), r(0.035, 0.07) * L, GRAIN, 1.6, 0.9);
  }
  if (Math.random() < 0.6 * Math.min(1, scale * 1.5)) {
    sand.emit(t, x, y + 0.1 * L, z, -c * v * 0.3, r(0.1, 0.3) * v, -s * v * 0.3, r(1.2, 2), r(0.5, 0.8) * L, DUST, 1.4, 0.35);
  }
}

/** Digging: sand flung out to both sides and back from the tool point, plus dust. `R` is the trench radius. */
export function kickDig(sand: SandPool, t: number, x: number, y: number, z: number, heading: number, R: number, amount: number, scale: KickScale) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const n = Math.round(amount * scale);
  const v = R * 2.4;
  for (let i = 0; i < n; i++) {
    const side = (Math.random() < 0.5 ? -1 : 1) * r(0.4, 1.2) * v;
    const back = r(-0.1, 0.9) * v;
    sand.emit(t + r(0, 0.03), x + r(-0.4, 0.4) * R, y + r(0, 0.2) * R, z + r(-0.4, 0.4) * R, -c * back - s * side, r(0.9, 2.2) * v, -s * back + c * side, r(0.55, 1.1), r(0.05, 0.12) * R, GRAIN, 1.1, 0.95);
  }
  if (Math.random() < 0.45 * Math.min(1, scale * 1.5)) {
    sand.emit(t, x, y + 0.3 * R, z, r(-0.3, 0.3) * v, r(0.2, 0.5) * v, r(-0.3, 0.3) * v, r(1.6, 2.6), r(1.2, 2) * R, DUST, 1.2, 0.4);
  }
}

/**
 * Worm sign: sand thrown up off the moving bulge and dust hanging behind it. `amp` 0..1 is how strongly the sign is
 * running, `R` the ridge radius, `dt` the frame time and `grain` the grain size (world units) at this distance.
 */
export function kickSign(
  sand: SandPool,
  t: number,
  dt: number,
  x: number,
  y: number,
  z: number,
  heading: number,
  speed: number,
  R: number,
  amp: number,
  scale: KickScale,
  ground: (x: number, z: number) => number,
  grain: number,
) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const grains = 1200 * scale * amp * dt;
  let n = Math.floor(grains) + (Math.random() < grains % 1 ? 1 : 0);
  const lift = R * 0.32 * amp;
  const fwd = Math.min(speed, 60) * 0.15;
  while (n-- > 0) {
    const lat = r(-1.1, 1.1) * R;
    const back = r(-0.3, 2.2) * R;
    const px = x - c * back - s * lat;
    const pz = z - s * back + c * lat;
    const py = ground(px, pz) + lift * r(0.5, 1);
    const out = lat * 0.35;
    sand.emit(t - r(0, dt), px, py, pz, c * fwd - s * out + r(-1.5, 1.5), r(4, 11) * (0.5 + 0.5 * amp), s * fwd + c * out + r(-1.5, 1.5), r(0.7, 1.3), grain * r(0.35, 0.8), GRAIN, 0.7, 0.5);
  }
  const dusts = 36 * scale * amp * dt;
  let m = Math.floor(dusts) + (Math.random() < dusts % 1 ? 1 : 0);
  while (m-- > 0) {
    const back = r(0, 2.6) * R;
    const px = x - c * back + r(-0.6, 0.6) * R;
    const pz = z - s * back + r(-0.6, 0.6) * R;
    const py = ground(px, pz) + lift * 0.6;
    // Low and trailing; now and then a taller wisp.
    const tall = Math.random() < 0.12;
    sand.emit(t - r(0, dt), px, py, pz, c * 2 + r(-1, 1), tall ? r(4, 8) : r(1.5, 3.5), s * 2 + r(-1, 1), r(3, 5), r(0.5, 0.9) * R, DUST, 0.6, 0.32);
  }
}
