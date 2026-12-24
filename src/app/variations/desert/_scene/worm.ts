/*
 * The worm's scene modules (L1). The detailed worm (#4) lives in lanes/cinema: the GPU body (wormBody.ts), the mouth
 * (wormMouth.ts) and the readouts (detailedWorm.ts); paths through the sand in path.ts. The old names stay exported.
 */
export { DetailedWorm as Worm, HEAD_SCALE, type DetailLevel } from "./lanes/cinema/detailedWorm";
export { buildPath as buildRun, breachPath, type WormPath as WormRun } from "./lanes/cinema/path";
