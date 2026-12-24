import * as THREE from "three";
import { rand } from "../../common";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { debugCinema, wormApi } from "./api";
import { DetailedWorm } from "./detailedWorm";
import { buildPath, type WormPath } from "./path";
import { SPINE_N } from "./wormBody";

/*
 * The colossus (L1, #5): every 40-70 s, when no attack is running and the camera is looking at the horizon, a worm
 * ten times the size of the attacking one rolls across the far dunes, its humps rising out of the sand and sinking
 * back, half hidden behind the nearer crests, a long trail of dust rising off it and drifting downwind. Low detail,
 * heavy fog. Emits colossusPass. `?debug=cinema` brings the first pass forward to a few seconds after load.
 */

/** Centre of the terrain grid and the radius the colossus stays inside (the dune mesh ends at 2700). */
const GRID_X = -10;
const GRID_Z = -150;
const KEEP = 2350;

export class ColossusSystem implements System {
  readonly name = "colossus";
  running = false;
  private ctx!: Ctx;
  private q!: QualityBudget;
  private worm: DetailedWorm | null = null;
  private path: WormPath | null = null;
  private next = 0;
  private announceU = 0;
  private announced = true;
  private f = new THREE.Vector3();
  private r = new THREE.Vector3();
  private M = new THREE.Vector3();
  private dir = new THREE.Vector3();

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.next = debugCinema() ? 4 : rand(30, 45);
    if (ctx.reduced) return;
    this.worm = new DetailedWorm(ctx.atmosphere.uniforms, ctx.view.uPxScale, 0);
    this.worm.setFogScale(0.3);
    this.worm.sway = 0.25;
    ctx.scene.add(this.worm.group);
  }

  setQuality(q: QualityBudget) {
    this.q = q;
  }

  /** Whether the horizon is in view and nothing else is going on. */
  private clear() {
    const ctx = this.ctx;
    const pose = ctx.camera.pose;
    const top = ctx.camera.top;
    return !wormApi(ctx)?.busy && Math.abs(pose.pitch) < 0.26 && top !== "swallow" && top !== "cinematics" && ctx.bus.storm.get() < 0.15;
  }

  /** Start a pass now. False under reduced motion or while one is running. */
  trigger() {
    const ctx = this.ctx;
    const worm = this.worm;
    if (!worm || this.running) return false;
    const g = ctx.ground.height;
    const cam = ctx.camera.camera.position;
    const yaw = ctx.camera.pose.yaw;
    const f = this.f.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const r = this.r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const D = rand(2250, 2600);
    const M = this.M.copy(cam).addScaledVector(f, D).addScaledVector(r, rand(-250, 250));
    // Keep the crossing over the dune mesh.
    const dx = M.x - GRID_X;
    const dz = M.z - GRID_Z;
    const dl = Math.hypot(dx, dz);
    if (dl > KEEP - 600) {
      const k = (KEEP - 600) / dl;
      M.x = GRID_X + dx * k;
      M.z = GRID_Z + dz * k;
    }
    const side = Math.random() < 0.5 ? 1 : -1;
    const dir = this.dir.copy(r).multiplyScalar(side).addScaledVector(f, rand(-0.25, 0.25)).normalize();
    // Eight times the attacking worm and more, kept low: the humps crest a few degrees over the far dunes.
    const R = rand(130, 165);
    const L = R * 14;
    const W = Math.min(D * 0.8, 2000);
    const step = R * 4.2;
    const count = Math.ceil((2 * W + L) / step) + 2;
    const pts: THREE.Vector3[] = [];
    const phase = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const p = M.clone().addScaledVector(dir, -W - L + i * step);
      p.addScaledVector(f, Math.sin(i * 0.7 + phase) * R * 0.9);
      const hump = Math.sin(i * 1.15 + phase);
      p.y = g(p.x, p.z) + (hump > 0 ? hump * R * 0.5 : hump * R * 1.9);
      pts.push(p);
    }
    const speed = (2 * W + L) / rand(30, 36);
    this.path = buildPath(pts, R, L, speed, g);
    worm.start(this.path, L);
    worm.openDirect = 0;
    this.running = true;
    // The head starts W to the side of the view and needs about ten seconds to reach the middle: announce the pass
    // (caption, score cue) as it nears the centre of the frame, not while it is still off-screen.
    this.announceU = L + W * 0.7;
    this.announced = false;
    return true;
  }

  update(f: Frame) {
    const ctx = this.ctx;
    const worm = this.worm;
    if (!worm || f.reduced) return;
    if (!this.running) {
      if (f.time >= this.next && (!this.clear() || !this.trigger())) this.next = f.time + 3;
      return;
    }
    const path = this.path;
    if (!path) return;
    worm.headU += path.speed * f.dt;
    if (!this.announced && worm.headU >= this.announceU) {
      this.announced = true;
      // Only when the horizon is still in view: a viewer who has scrolled on gets no caption for a worm they cannot see.
      if (this.clear()) ctx.events.emit("colossusPass");
    }
    if (worm.headU - path.bodyLength >= path.length - path.radius * 2) {
      worm.stop();
      this.running = false;
      this.path = null;
      this.next = f.time + rand(40, 70);
      return;
    }
    worm.update(f.dt, f.time, ctx.ground.height);
    this.dust(f, path);
  }

  /** A long trail: dust boiling up where the body breaks the surface, and off the tops of the humps. */
  private dust(f: Frame, path: WormPath) {
    const worm = this.worm;
    const dt = f.dt;
    if (!worm || dt <= 0) return;
    const sand = this.ctx.sand;
    const R = path.radius;
    const k = this.q.particleScale;
    const sp = worm.spine;
    for (let i = 2; i < SPINE_N; i += 2) {
      const a = sp[(i - 2) * 3 + 1] - worm.groundY[i - 2];
      const b = sp[i * 3 + 1] - worm.groundY[i];
      const crossing = a <= 0 !== b <= 0;
      const top = b > R * 0.6 && b > a;
      if (!crossing && !(top && Math.random() < 0.08)) continue;
      const n = Math.floor((crossing ? 22 : 5) * k * dt + Math.random());
      for (let j = 0; j < n; j++) {
        const x = sp[i * 3] + (Math.random() - 0.5) * R * 1.6;
        const z = sp[i * 3 + 2] + (Math.random() - 0.5) * R * 1.6;
        const y = crossing ? worm.groundY[i] + Math.random() * R * 0.3 : sp[i * 3 + 1] + R * 0.6;
        const vy = crossing ? 6 + Math.random() * 10 : 2 + Math.random() * 4;
        sand.emit(f.time - Math.random() * dt, x, y, z, (Math.random() - 0.5) * 8, vy, (Math.random() - 0.5) * 8, 9 + Math.random() * 6, R * (0.45 + Math.random() * 0.6), 1, 0.35, crossing ? 0.55 : 0.35);
      }
    }
  }

  dispose() {
    const ctx = this.ctx;
    if (!ctx || !this.worm) return;
    ctx.scene.remove(this.worm.group);
    this.worm.dispose();
    this.worm = null;
  }
}
