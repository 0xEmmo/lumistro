import type { PrintStyle } from "./prints";

/*
 * Tunables for the ground lane. Sizes are world units and grow with distance from the camera, so prints, trenches
 * and worm sign keep a steady size on screen; every size has a floor in height-field texels so the shape survives the
 * field's resolution on every tier.
 */

export const TUNE = {
  /* footprints */
  printStyle: "boot" as PrintStyle,
  /** Print length per unit of distance from the camera. */
  printPerDist: 0.08,
  /** Shortest print, in height-field texels and in world units (the larger wins). */
  printMinTexels: 9,
  printMin: 2.4,
  printMax: 10,
  printDepth: 1.6,
  /** Heel to heel, one foot to the other, in print lengths. */
  stride: 1.45,
  lateral: 0.2,
  toeOut: 0.1,

  /* digging */
  digPerDist: 0.02,
  digMinTexels: 2.6,
  digMin: 1.1,
  digMax: 5,
  /** Trench segments are pressed every `digSpacing` radii of drag. */
  digSpacing: 0.4,
  digStrength: 0.32,
  /** Grains thrown per trench segment (before the tier's particle scale). */
  digGrains: 7,
  /** Touch: hold this long (s) without moving, then drag, to dig. */
  touchHold: 0.35,

  /* worm sign (the hunt) */
  ridgePerDist: 0.08,
  ridgeMinTexels: 7,
  ridgeMin: 7,
  ridgeMax: 16,
  /** Bulge height per radius at full strength (the ridge stamp accumulates along the path). */
  ridgeStrength: 0.42,
  /** Stamps every `ridgeSpacing` radii of travel. */
  ridgeSpacing: 0.35,
  /** The bulge settles this many radii behind the head, leaving `ridgeResidual` of its height as a scar. */
  ridgeLag: 2.4,
  ridgeResidual: 0.22,
};

export const clampN = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** Print length at a distance from the camera. `texel` is the height field's world units per texel. */
export function printLength(dist: number, texel: number) {
  return clampN(dist * TUNE.printPerDist, Math.max(TUNE.printMin, TUNE.printMinTexels * texel), TUNE.printMax);
}

export function digRadius(dist: number, texel: number) {
  return clampN(dist * TUNE.digPerDist, Math.max(TUNE.digMin, TUNE.digMinTexels * texel), TUNE.digMax);
}

export function ridgeRadius(dist: number, texel: number) {
  return clampN(dist * TUNE.ridgePerDist, Math.max(TUNE.ridgeMin, TUNE.ridgeMinTexels * texel), TUNE.ridgeMax);
}
