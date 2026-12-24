/**
 * Profiling switches for `?debug=sky` (window.__sky.off): parts of the sky lane to leave out of the frame, so their
 * cost can be measured on the real page. Empty in normal use; the systems check it once per frame.
 */
export type PerfPart = "wall" | "pass" | "puffs" | "grit" | "bolt" | "debris" | "depth" | "dome" | "heat" | "craft";
export const perfOff = new Set<PerfPart>();
