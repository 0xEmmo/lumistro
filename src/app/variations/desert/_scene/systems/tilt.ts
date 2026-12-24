/**
 * #17 Tilt. Owner: L2 (ground). The implementation lives in `_scene/lanes/ground/`.
 * Device orientation (iOS permission asked inside the first tap) leans the camera through ctx.input.setTilt and shifts
 * the sun and haze through ctx.atmosphere.offsets. Without motion, a finger drag on touch screens stands in.
 * Provides `ctx.api.get("tilt")`.
 */
export { TiltSystem } from "../lanes/ground/TiltSystem";
export type { TiltApi } from "../lanes/ground/TiltSystem";
