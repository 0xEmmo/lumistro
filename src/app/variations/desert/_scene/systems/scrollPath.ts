import * as THREE from "three";
import { clamp, DEG, lerp, smootherstep } from "../common";
import { PRIORITY } from "../core/camera";
import { SUN_AZIMUTH } from "../core/atmosphere";
import type { Ctx, Frame, System } from "../core/types";

/*
 * The original scroll camera (core, frozen): four stops (hero, experience, work, contact) placed on the dunes,
 * interpolated by f.scroll.stage with a smootherstep, plus a slow drift. Requests the camera at PRIORITY.scroll, so
 * any higher request (ride, map fly-to, cinematic, swallow) takes over and hands back by releasing.
 */

type Key = { x: number; z: number; above: number; yaw: number; pitch: number };

/** Camera stops, one per content section: opening, experience, work (aerial), contact (into the sun). */
const KEYS: Key[] = [
  { x: 0, z: 0, above: 15, yaw: 0, pitch: -1.2 },
  { x: -30, z: -95, above: 42, yaw: -14, pitch: -13 },
  { x: -40, z: -180, above: 180, yaw: -24, pitch: -46 },
  { x: 70, z: 40, above: 15, yaw: 38, pitch: -0.6 },
];

export type ScrollStop = { pos: THREE.Vector3; yaw: number; pitch: number };

export interface ScrollPathApi {
  /** The four placed stops (hero, experience, work, contact), in world units and radians. Re-placed on resize. */
  readonly keys: readonly ScrollStop[];
  /** Yaw of the scroll shot this frame before drift and parallax (radians). */
  readonly baseYaw: number;
  /** The scroll shot this frame, after drift (what PRIORITY.scroll asks for). */
  readonly pose: { readonly position: THREE.Vector3; readonly yaw: number; readonly pitch: number };
}

declare module "../core/types" {
  interface SystemApis {
    scrollPath: ScrollPathApi;
  }
}

export class ScrollPathSystem implements System, ScrollPathApi {
  readonly name = "scrollPath";
  keys: ScrollStop[] = [];
  baseYaw = 0;
  readonly pose = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private ctx!: Ctx;

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.place();
    ctx.api.provide("scrollPath", this);
  }

  resize() {
    this.place();
  }

  /** The opening view turns just far enough toward the sun to keep it in frame; every stop clears the dunes ahead. */
  private place() {
    const cam = this.ctx.camera;
    const ground = this.ctx.ground.height;
    const halfH = Math.atan(Math.tan((cam.autoFov * DEG) / 2) * cam.aspect);
    const heroYaw = SUN_AZIMUTH / DEG - Math.atan(0.72 * Math.tan(halfH)) / DEG;
    let bestX = 0;
    let best = -Infinity;
    for (let x = -90; x <= 90; x += 6) {
      const score = ground(x, 0) - Math.abs(x) * 0.25;
      if (score > best) {
        best = score;
        bestX = x;
      }
    }
    this.keys = KEYS.map((k, i) => {
      const x = i === 0 ? bestX : k.x + bestX * 0.5;
      const z = k.z;
      const yaw = (i === 0 ? Math.max(0, heroYaw) : k.yaw) * DEG;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      let y = ground(x, z) + k.above;
      if (k.above < 60) {
        for (let d = 30; d <= 700; d += 15) {
          const h = ground(x + fx * d, z + fz * d);
          y = Math.max(y, h + 3 - d * 0.03);
        }
      }
      return { pos: new THREE.Vector3(x, y, z), yaw, pitch: k.pitch * DEG };
    });
  }

  update(f: Frame) {
    const keys = this.keys;
    if (keys.length < 2) return;
    const s = clamp(f.scroll.stage, 0, keys.length - 1);
    const i = Math.min(Math.floor(s), keys.length - 2);
    const t = smootherstep(s - i);
    const a = keys[i];
    const b = keys[i + 1];
    const pos = this.pose.position.lerpVectors(a.pos, b.pos, t);
    let yaw = lerp(a.yaw, b.yaw, t);
    const pitch = lerp(a.pitch, b.pitch, t);
    this.baseYaw = yaw;
    if (!f.reduced) {
      const time = f.time;
      pos.x += Math.sin(time * 0.05) * 4;
      pos.z += Math.sin(time * 0.037 + 1.3) * 3;
      yaw += Math.sin(time * 0.03) * 0.5 * DEG;
    }
    pos.y = Math.max(pos.y, this.ctx.ground.height(pos.x, pos.z) + 5);
    this.pose.yaw = yaw;
    this.pose.pitch = pitch;
    this.ctx.camera.request("scroll", this.pose, PRIORITY.scroll);
  }

  dispose() {
    this.ctx?.camera.release("scroll", { cut: true });
  }
}
