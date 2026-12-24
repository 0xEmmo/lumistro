import type * as THREE from "three";
import type { EruptSource, WormPhase } from "../../bus";
import type { Ctx } from "../../core/types";
import type { DetailedWorm } from "./detailedWorm";
import type { WormPath } from "./path";

/*
 * The worm handle the cinema lane provides as ctx.api "worm" (CONTRACT.md section 7), with the detailed worm as its
 * body. `worm` keeps the fields other lanes read: spine (NR x 3, tail to head), ringRadius (NR), NR, headU.
 */

export interface EruptOptions {
  /** The far Contact breach: a bigger, slower worm with lighter fog. */
  finale?: boolean;
  /** Bearing the arc is laid out against (radians, camera-yaw convention); default the scroll shot's yaw. */
  yaw?: number;
  /** Mirror the arc (it approaches from the other side). */
  mirror?: boolean;
  source?: EruptSource;
  /** Body radius override (world units). */
  radius?: number;
  /** Arc height and span override, in body radii (defaults 5.4 and 9.5). */
  height?: number;
  span?: number;
}

export interface WormApi {
  readonly phase: WormPhase;
  /** Seconds (scene time) since the phase began. */
  readonly phaseTime: number;
  /** Not idle. */
  readonly busy: boolean;
  /** The body has broken the surface in the current run. */
  readonly emerged: boolean;
  /** The current (or last) run is the Contact finale. */
  readonly finale: boolean;
  /** What started the current run. */
  readonly source: EruptSource;
  /** The breach point (the thumper, or where eruptAt aimed) and the dive point of the current run. */
  readonly breach: THREE.Vector3;
  readonly dive: THREE.Vector3;
  /** The worm: body, mouth and readouts (spine, ringRadius, NR, headU, headPos, headDir). */
  readonly worm: DetailedWorm;
  /** The run being played, or null. */
  readonly run: WormPath | null;
  /** The head (mouth centre) in world space. False when no run is active. */
  headPosition(out: THREE.Vector3): boolean;
  /** The worm-sign ridge head (x, ground y, z) during the sign phase. False otherwise. */
  signPosition(out: THREE.Vector3): boolean;
  /** Plant the thumper at a ground point and start the sequence. False when busy or under reduced motion. */
  plantAt(x: number, z: number): boolean;
  /** Breach at (x, z) now, skipping the thumper and the sign. False when busy or under reduced motion. */
  eruptAt(x: number, z: number, opts?: EruptOptions): boolean;
}

declare module "../../core/types" {
  interface SystemApis {
    worm: WormApi;
  }
}

/** The worm handle, or undefined before the worm system is up. */
export function wormApi(ctx: Ctx): WormApi | undefined {
  return ctx.api.get("worm");
}

export function provideWorm(ctx: Ctx, api: WormApi) {
  ctx.api.provide("worm", api);
}

/** `?debug=cinema`: short waits for the colossus and the finale, for checking them. */
export function debugCinema() {
  try {
    return new URLSearchParams(window.location.search).get("debug") === "cinema";
  } catch {
    return false;
  }
}
