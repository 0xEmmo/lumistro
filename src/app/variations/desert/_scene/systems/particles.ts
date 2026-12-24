import { rand } from "../common";
import { byTier } from "../core/quality";
import { Spice } from "../particles";
import type { Ctx, Frame, QualityBudget, System } from "../core/types";

/*
 * Ambient particles (L4): spice motes drifting around the camera (they flare after a breach: atmosphere.spiceBoost,
 * decayed here), and gusts that skate a veil of sand across the dunes every few seconds (emits "gust").
 */

export class ParticlesSystem implements System {
  readonly name = "particles";
  private ctx!: Ctx;
  private q!: QualityBudget;
  private spice: Spice | null = null;
  private nextGust = 3;

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.build();
  }

  private build() {
    if (this.spice) {
      this.ctx.scene.remove(this.spice.points);
      this.spice.dispose();
    }
    this.spice = new Spice(this.ctx.atmosphere.uniforms, this.ctx.view, this.q.spiceMotes);
    this.ctx.scene.add(this.spice.points);
  }

  setQuality(q: QualityBudget) {
    const rebuild = q.spiceMotes !== this.q.spiceMotes;
    this.q = q;
    if (rebuild) this.build();
  }

  update(f: Frame) {
    const atm = this.ctx.atmosphere;
    atm.spiceBoost *= Math.exp(-f.dt / 2.6);
    this.nextGust -= f.dt;
    if (this.nextGust <= 0) {
      this.gust(f);
      this.nextGust = rand(4.5, 8.5);
    }
  }

  /** A thin veil of sand skating off the surface: many fine motes, not a few big puffs. */
  private gust(f: Frame) {
    if (f.reduced) return;
    const ctx = this.ctx;
    const t = f.time;
    const cam = ctx.camera.camera.position;
    const yaw = (ctx.api.get("scrollPath")?.baseYaw ?? ctx.camera.pose.yaw) + rand(-0.4, 0.4);
    const d = rand(70, 260);
    const cx = cam.x - Math.sin(yaw) * d;
    const cz = cam.z - Math.cos(yaw) * d;
    const w = ctx.atmosphere.uniforms.uWind1.value;
    const ground = ctx.ground.height;
    const n = byTier(this.q, [70, 140, 320, 320]);
    for (let i = 0; i < n; i++) {
      const along = rand(-40, 40);
      const x = cx - w.y * along + rand(-5, 5);
      const z = cz + w.x * along + rand(-5, 5);
      const y = ground(x, z) + rand(0.1, 1.5);
      const sp = rand(9, 18);
      ctx.sand.emit(t + rand(0, 0.9), x, y, z, w.x * sp, rand(0.4, 2), w.y * sp, rand(2.5, 4.5), rand(0.4, 1.1), 1, 0.12, 0.55);
    }
    ctx.events.emit("gust", { strength: 1 });
  }

  dispose() {
    if (!this.spice) return;
    this.ctx.scene.remove(this.spice.points);
    this.spice.dispose();
    this.spice = null;
  }
}
