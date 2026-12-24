import type { GroundService } from "../../core/ground";

/*
 * Shapes pressed into the sand, composed from the ground service's stamp kinds (ctx.ground.stamp). Angles follow the
 * ground convention: radians, local +X (the direction of travel) turned toward +Z. For a walker heading (cos a, sin a)
 * the right-hand side is (-sin a, cos a).
 */

export type Foot = -1 | 1;
export type PrintStyle = "boot" | "oval" | "soft";

const DEG = Math.PI / 180;

/**
 * One footprint, `length` world units heel to toe, centred at (x, z), toe along `angle`. `foot` is -1 for the left
 * foot and +1 for the right (the ball sits toward the inside of the foot). `depth` 1 is a firm step in dry sand.
 * Returns the number of stamps the ground accepted.
 */
export function pressFootprint(ground: GroundService, x: number, z: number, angle: number, length: number, foot: Foot, depth = 1, style: PrintStyle = "boot") {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Right-hand side of the foot.
  const rx = -s;
  const rz = c;
  let n = 0;
  if (style === "oval") {
    if (ground.stamp("footprint", x, z, length / 3.23, 1.4 * depth, angle)) n++;
    return n;
  }
  if (style === "soft") {
    // A soft pit (an inverted ridge) inside a wider, gentle swell: the swell's shoulders read as the rim.
    const r1 = length * 0.62;
    if (ground.stamp("ridge", x, z, r1 * 1.5, 0.3 * depth, angle)) n++;
    if (ground.stamp("ridge", x, z, r1, -0.95 * depth, angle)) n++;
    return n;
  }
  // "boot": one oval for the whole sole, with the toe and the heel pressed deeper inside it.
  const L = length;
  const R = L / 3.23;
  // The sole twice: each footprint stamp adds at most 0.55 churn, and the ripples only vanish where it reaches 1.
  if (ground.stamp("footprint", x, z, R, 0.75 * depth, angle)) n++;
  if (ground.stamp("footprint", x + c * 0.02 * L, z + s * 0.02 * L, R * 0.96, 0.75 * depth, angle)) n++;
  const tx = x + c * 0.2 * L - rx * foot * 0.03 * L;
  const tz = z + s * 0.2 * L - rz * foot * 0.03 * L;
  if (ground.stamp("footprint", tx, tz, R * 0.62, 0.8 * depth, angle - foot * 5 * DEG)) n++;
  const hx = x - c * 0.25 * L;
  const hz = z - s * 0.25 * L;
  if (ground.stamp("footprint", hx, hz, R * 0.55, 0.95 * depth, angle)) n++;
  return n;
}

/** One segment of a trench along `angle`, `radius` about half its width; berms rise either side. */
export function pressTrench(ground: GroundService, x: number, z: number, angle: number, radius: number, strength: number) {
  return ground.stamp("dig", x, z, radius, strength, angle) ? 1 : 0;
}

/** One segment of worm sign: a raised bulge along `angle`. Negative strength takes it back down. */
export function pressRidge(ground: GroundService, x: number, z: number, angle: number, radius: number, strength: number) {
  return ground.stamp("ridge", x, z, radius, strength, angle) ? 1 : 0;
}
