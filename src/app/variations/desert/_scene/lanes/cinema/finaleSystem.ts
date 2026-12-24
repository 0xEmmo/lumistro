import * as THREE from "three";
import type { WormPhase } from "../../bus";
import { clamp } from "../../common";
import { dirFromAngles } from "../../core/atmosphere";
import type { Ctx, Frame, System } from "../../core/types";
import { debugCinema, wormApi } from "./api";

/*
 * The Contact finale (L1): once the scroll reaches Contact, a far worm breaches, then again every 13 s after each
 * finale run ends while you stay there. At night (timeOfDay past 2.5) the breach is laid out so the top of its arc
 * crosses the big moon as seen from the Contact shot, a silhouette against the disc; by day it rises across the low sun.
 */

const R_NIGHT = 34;
const R_DAY = 30;
const HEIGHT = 5.4;
const SPAN = 9.5;

export class FinaleSystem implements System {
  readonly name = "finale";
  private ctx!: Ctx;
  private nextFinale = 0;
  private prevPhase: WormPhase = "idle";
  private dir = new THREE.Vector3();

  init(ctx: Ctx) {
    this.ctx = ctx;
  }

  update(f: Frame) {
    const ctx = this.ctx;
    const worm = wormApi(ctx);
    const path = ctx.api.get("scrollPath");
    if (!worm || !path) return;
    const phase = worm.phase;
    if (this.prevPhase !== "idle" && phase === "idle" && worm.finale) this.nextFinale = f.time + (debugCinema() ? 4 : 13);
    this.prevPhase = phase;
    if (f.reduced || f.scroll.stage <= 2.55 || phase !== "idle" || f.time <= this.nextFinale) return;
    const k = path.keys[3];
    if (k) this.launch(k.pos, k.yaw);
  }

  /** Breach so the top of the arc sits on the moon (night) or the sun, seen from the camera at `cam`. */
  launch(cam: THREE.Vector3, yaw: number) {
    const ctx = this.ctx;
    const worm = wormApi(ctx);
    if (!worm) return false;
    const atm = ctx.atmosphere;
    const night = atm.timeOfDay > 2.5;
    const light = night ? atm.moons[0] : atm.sun;
    const elev = Math.max(light.elevation, 1.5 * (Math.PI / 180));
    const d = dirFromAngles(light.azimuth, elev, this.dir);
    const hx = d.x;
    const hz = d.z;
    const hl = Math.hypot(hx, hz) || 1;
    const ux = hx / hl;
    const uz = hz / hl;
    const R = night ? R_NIGHT : R_DAY;
    const g = ctx.ground.height;
    // The arc lies across the line of sight and runs left to right (mirrored approach), its top 0.38 of the span
    // along the arch (camera right) from the breach. Find the distance at which that top stands at the light's
    // elevation (a touch above the disc's centre at night, so the body crosses its bright upper half).
    const archX = Math.cos(yaw);
    const archZ = -Math.sin(yaw);
    const lift = night ? light.size * 0.12 : 0;
    const tanE = Math.tan(elev + lift);
    let dist = 1250;
    for (let i = 0; i < 3; i++) {
      const ax = cam.x + ux * dist;
      const az = cam.z + uz * dist;
      const top = g(ax, az) + R * HEIGHT;
      dist = clamp((top - cam.y) / Math.max(tanE, 0.02), 700, 2300);
    }
    const ax = cam.x + ux * dist;
    const az = cam.z + uz * dist;
    const back = R * SPAN * 0.38;
    const x = ax - archX * back;
    const z = az - archZ * back;
    return worm.eruptAt(x, z, { finale: true, yaw, mirror: true, source: "finale", radius: R, height: HEIGHT, span: SPAN });
  }

  dispose() {}
}
