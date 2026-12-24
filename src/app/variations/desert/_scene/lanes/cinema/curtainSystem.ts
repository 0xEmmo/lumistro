import * as THREE from "three";
import { clamp } from "../../common";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { wormApi } from "./api";
import { Shockwave } from "./shockwave";
import { WormSand } from "./wormSand";

/*
 * Sand off the worm (L1, #4): the falling sheets and lip streams while the body is up, grains, dust plumes and
 * billows from the shared sand pool, and on every breach and dive a burst of debris, a dust shockwave, a crater and
 * ripples stamped into the sand. Runs after the worm system, so it reads this frame's spine.
 */

const STREAMS_PER_LIP = [1, 2, 3, 4] as const;

export class CurtainSystem implements System {
  readonly name = "curtain";
  private ctx!: Ctx;
  private q!: QualityBudget;
  private sand: WormSand | null = null;
  private shock: Shockwave | null = null;
  private camRight = new THREE.Vector3();
  private at = new THREE.Vector3();
  private unsubs: (() => void)[] = [];

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.sand = new WormSand(ctx.atmosphere.uniforms, STREAMS_PER_LIP[this.q.level]);
    this.shock = new Shockwave(ctx.atmosphere.uniforms);
    ctx.scene.add(this.sand.group, this.shock.group);
    this.unsubs.push(
      ctx.events.on("erupt", (e) => this.breach(e.x, e.y, e.z, e.radius, e.finale, 1)),
      ctx.events.on("dive", (e) => this.breach(e.x, e.y, e.z, wormApi(ctx)?.run?.radius ?? 18, e.finale, 0.6)),
    );
  }

  setQuality(q: QualityBudget) {
    if (q.level === this.q.level) {
      this.q = q;
      return;
    }
    this.q = q;
    const ctx = this.ctx;
    if (this.sand) {
      ctx.scene.remove(this.sand.group);
      this.sand.dispose();
    }
    this.sand = new WormSand(ctx.atmosphere.uniforms, STREAMS_PER_LIP[q.level]);
    ctx.scene.add(this.sand.group);
  }

  /** Debris, shockwave, crater and ripples where the body breaks the surface (amount 1) or dives (less). */
  private breach(x: number, y: number, z: number, R: number, far: boolean, amount: number) {
    const ctx = this.ctx;
    const time = ctx.time.time;
    const k = this.q.particleScale;
    this.at.set(x, y, z);
    this.sand?.burst(ctx.sand, this.at, R, far ? amount * 0.55 : amount, far ? 2.2 : 1, time, k);
    this.shock?.trigger(x, y, z, R, time, amount * (far ? 0.8 : 1), far ? 0.4 : 0.7, ctx.ground);
  }

  update(f: Frame) {
    const ctx = this.ctx;
    const sand = this.sand;
    const shock = this.shock;
    if (!sand || !shock) return;
    const api = wormApi(ctx);
    const worm = api?.worm;
    const ground = ctx.ground.height;
    if (!api || !worm || !api.run || !worm.active) {
      sand.hide();
    } else {
      const yaw = ctx.camera.pose.yaw;
      this.camRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
      sand.setFogScale(api.finale ? 0.32 : 0.55);
      sand.update(worm, ground, this.camRight, ctx.camera.camera.position);
      if (api.emerged) {
        const dist = api.breach.distanceTo(ctx.camera.camera.position);
        const near = api.finale ? 0.35 : clamp(1.4 - dist / 700, 0.35, 1);
        sand.emit(worm, ctx.sand, ground, f.time, f.dt, this.q.particleScale * near, api.finale);
      }
    }
    shock.update(f.time, f.dt, ground, ctx.sand, this.q.particleScale, ctx.ground);
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    const ctx = this.ctx;
    if (this.sand) {
      ctx.scene.remove(this.sand.group);
      this.sand.dispose();
      this.sand = null;
    }
    if (this.shock) {
      ctx.scene.remove(this.shock.group);
      this.shock.dispose();
      this.shock = null;
    }
  }
}
