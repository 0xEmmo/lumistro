/**
 * #12 Footprints and digging. Owner: L2 (ground). The implementation lives in `_scene/lanes/ground/`.
 * Walking the pointer over open sand leaves footprints; dragging digs a trench (clicks stay with the thumper); a touch
 * swipe walks, and hold-then-drag digs. Provides `ctx.api.get("footprints")`.
 */
export { FootprintsSystem } from "../lanes/ground/FootprintsSystem";
export type { FootprintsApi } from "../lanes/ground/FootprintsSystem";
