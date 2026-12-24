/**
 * #3 The hunt. Owner: L2 (ground). The implementation lives in `_scene/lanes/ground/`.
 * A steady walking pace (or steady clicks) brings worm sign that chases the pointer; it emits huntStart, huntLost and
 * huntCaught { x, z } (the worm system erupts there). Provides `ctx.api.get("hunt")`; the phase is mirrored to the
 * `huntPhase` channel in `_scene/lanes/ground/state.ts`.
 */
export { HuntSystem } from "../lanes/ground/HuntSystem";
export type { HuntApi } from "../lanes/ground/HuntSystem";
