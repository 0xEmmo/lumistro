import * as THREE from "three";
import { bus } from "../bus";
import { clamp, DEG, rand } from "../common";
import { Thumper } from "../thumper";
import type { ClickInfo, Ctx, Frame, System } from "../core/types";

/*
 * The thumper (L1): the device, its beats, and the two ways to plant it: a click on open sand (not a drag) and the
 * "Call the worm" button (bus.call). Planting hands over to the worm system (ctx.api.get("worm").plantAt), which runs
 * the attack sequence and tells this system when to place and hide the device.
 */

/** Seconds between beats. */
export const THUMP_PERIOD = 0.7;

export interface ThumperApi {
  /** The device is in the sand (dropping in or beating). */
  readonly planted: boolean;
  /** Where it stands (ground point). */
  readonly position: THREE.Vector3;
  readonly period: number;
  /** Scene time of the last beat. */
  readonly lastThump: number;
  /** Drop the device in at a ground point and start the pressure rings (beats run while the worm phase is thumping or sign). */
  place(x: number, y: number, z: number): void;
  /** Take it away (the worm swallowed it): hides the mesh and stops the rings. */
  hide(): void;
}

declare module "../core/types" {
  interface SystemApis {
    thumper: ThumperApi;
  }
}

export class ThumperSystem implements System, ThumperApi {
  readonly name = "thumper";
  readonly position = new THREE.Vector3();
  readonly period = THUMP_PERIOD;
  private ctx!: Ctx;
  private device: Thumper | null = null;
  private unsubs: (() => void)[] = [];
  private hit = new THREE.Vector3();

  get planted() {
    return !!this.device?.group.visible;
  }

  get lastThump() {
    return this.device?.lastThump ?? -10;
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.device = new Thumper(ctx.atmosphere.uniforms, ctx.view);
    ctx.scene.add(this.device.group);
    ctx.api.provide("thumper", this);
    this.unsubs.push(
      ctx.input.onClick(this.onClick),
      bus.call.subscribe(() => this.callDefault()),
    );
  }

  place(x: number, y: number, z: number) {
    const d = this.device;
    if (!d) return;
    const time = this.ctx.time.time;
    this.position.set(x, y, z);
    d.place(x, y, z, time);
    d.lastThump = time - THUMP_PERIOD + 0.4;
    this.ctx.ground.features.uThump.value.set(x, z, -100, 1);
  }

  hide() {
    if (this.device) this.device.group.visible = false;
    this.ctx.ground.features.uThump.value.w = 0;
  }

  update(f: Frame) {
    const d = this.device;
    const worm = this.ctx.api.get("worm");
    if (!d || !worm || (worm.phase !== "thumping" && worm.phase !== "sign")) return;
    const time = f.time;
    d.animate(time, THUMP_PERIOD);
    if (time - d.lastThump >= THUMP_PERIOD) {
      d.lastThump = time;
      this.ctx.ground.features.uThump.value.z = time;
      this.ctx.audio.thump(1);
      this.puff(this.position, 26, 2, time);
      this.ctx.events.emit("thump", { x: this.position.x, z: this.position.z, strength: 1 });
    }
  }

  /* --------------------------------------------------------------- planting */

  /** Runs inside the click, so audio can start in the same gesture. */
  private onClick = (c: ClickInfo) => {
    const ctx = this.ctx;
    if (!c.onCanvas || c.dragged || ctx.reduced) return;
    const worm = ctx.api.get("worm");
    if (!worm || worm.phase !== "idle") return;
    if (!ctx.input.pick(c.x, c.y, this.hit)) return;
    this.clampPlant(this.hit);
    ctx.audio.ensure();
    worm.plantAt(this.hit.x, this.hit.z);
  };

  private callDefault() {
    const ctx = this.ctx;
    const worm = ctx.api.get("worm");
    if (ctx.reduced || !worm || worm.phase !== "idle") return;
    ctx.audio.ensure();
    const p = this.findSpot();
    worm.plantAt(p.x, p.z);
  }

  /** Keep the breach inside a distance where it reads as colossal, not cropped or lost. */
  private clampPlant(p: THREE.Vector3) {
    const cam = this.ctx.camera.camera.position;
    const dx = p.x - cam.x;
    const dz = p.z - cam.z;
    const dist = Math.hypot(dx, dz) || 1;
    const k = clamp(dist, 210, 480) / dist;
    p.x = cam.x + dx * k;
    p.z = cam.z + dz * k;
    p.y = this.ctx.ground.height(p.x, p.z);
    return p;
  }

  /** Open sand in plain view, clear of the text, at a distance where the breach reads as colossal. */
  private findSpot() {
    const ctx = this.ctx;
    const camera = ctx.camera.camera;
    const ground = ctx.ground.height;
    const yaw = ctx.api.get("scrollPath")?.baseYaw ?? ctx.camera.pose.yaw;
    const cam = camera.position;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const rect = ctx.canvas.getBoundingClientRect();
    const avoid = ctx.dom.avoidRects();
    const v = new THREE.Vector3();
    let best: THREE.Vector3 | null = null;
    let bestScore = -Infinity;
    for (let d = 240; d <= 460; d += 30) {
      for (let a = -28; a <= 28; a += 4) {
        const side = Math.tan(a * DEG) * d;
        const x = cam.x + fx * d + rx * side;
        const z = cam.z + fz * d + rz * side;
        const p = new THREE.Vector3(x, ground(x, z), z);
        v.set(p.x, p.y + 4, p.z).project(camera);
        if (v.z > 1) continue;
        const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (0.5 - v.y * 0.5) * rect.height;
        if (sx < rect.width * 0.08 || sx > rect.width * 0.92 || sy > rect.height - 80) continue;
        if (!this.inView(p)) continue;
        const hidden = avoid.some((r) => sx > r.left - 28 && sx < r.right + 28 && sy > r.top - 28 && sy < r.bottom + 28);
        // Right of centre, so the arc sweeps back across the frame toward the sun.
        const score = -Math.abs(d - 330) / 60 - Math.abs(a - 14) / 12 - (hidden ? 6 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }
    if (best) return best;
    const x = cam.x + fx * 330 - rx * 40;
    const z = cam.z + fz * 330 - rz * 40;
    return new THREE.Vector3(x, ground(x, z), z);
  }

  /** Whether a point `lift` units above p is visible from the camera over the dunes. */
  private inView(p: THREE.Vector3, lift = 5) {
    const cam = this.ctx.camera.camera.position;
    const ground = this.ctx.ground.height;
    for (let k = 1; k < 48; k++) {
      const t = k / 48;
      const x = cam.x + (p.x - cam.x) * t;
      const z = cam.z + (p.z - cam.z) * t;
      const y = cam.y + (p.y + lift - cam.y) * t;
      if (y < ground(x, z) + 0.4) return false;
    }
    return true;
  }

  private puff(at: THREE.Vector3, n: number, dust: number, t: number) {
    const sand = this.ctx.sand;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(2, 7);
      sand.emit(t, at.x + Math.cos(a), at.y + 0.3, at.z + Math.sin(a), Math.cos(a) * sp, rand(1.5, 4), Math.sin(a) * sp, rand(0.6, 1.3), rand(0.12, 0.3), 0, 1.2);
    }
    for (let i = 0; i < dust; i++) {
      sand.emit(t, at.x + rand(-1, 1), at.y + 0.6, at.z + rand(-1, 1), rand(-1.5, 1.5), rand(0.5, 1.5), rand(-1.5, 1.5), rand(1.6, 2.6), rand(1.4, 2.6), 1, 1.2);
    }
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (!this.device) return;
    this.ctx.scene.remove(this.device.group);
    this.device.dispose();
    this.device = null;
  }
}
