import * as THREE from "three";
import { smoothstep } from "../../common";
import type { Ctx, Frame, QualityBudget, SectionName, System } from "../../core/types";
import { Lightning } from "./lightning";
import type { SkyApi } from "./skySystem";
import { StormParticles } from "./stormParticles";
import { StormPass } from "./stormPass";
import { StormWall, type SheetSpec } from "./stormWall";
import { perfOff } from "./perf";

/*
 * Sandstorms (#10), scrubbed by the scroll through the stormA (Experience → Work) and stormB (Work → Contact) zones.
 *
 * When a zone becomes active the storm takes its bearing from the camera: a dust slab 600 units thick whose front
 * starts 1750 units away off to one side (A from the right, B from the left) and closes in with the zone's progress.
 * The zone is 180svh, so it covers the whole viewport for progress 0.36-0.64: the front reaches the camera at 0.40 and
 * swallows the view from that side, the camera is inside until 0.60 (the light changes in the dark core, 0.455-0.525),
 * then the back passes and the dust thins away while the next section forms.
 *
 * Pieces: the wall sheets (seen from outside), the 'storm' post pass (inside, by optical depth through the slab),
 * near grit and puffs, static lightning that lights the dust, the wall and the dome, dust kicked off the front into
 * the shared sand pool, and the light dimmed and tinted by dust in the air. bus.storm feeds the DOM veil.
 * Reduced motion: no wall, particles or lightning; the zone is a calm crossfade through dust.
 */

export type StormWhich = "A" | "B";

export interface StormApi {
  /** Storm strength at the camera, 0..1 (mirrored to bus.storm). */
  readonly intensity: number;
  /** How far inside the dust the camera is, 0..1. */
  readonly inside: number;
  /** The storm running now, or null. */
  readonly which: StormWhich | null;
  /** Its zone progress, 0..1. */
  readonly progress: number;
  /** Force a storm's progress (lab, debug), or null to follow the scroll. */
  setOverride(which: StormWhich, p: number | null): void;
  /** Strike a bolt now, where it will be seen (debug). */
  strike(): void;
}

declare module "../../core/types" {
  interface SystemApis {
    storm: StormApi;
  }
}

/** Which zone progress drives a storm. 'through' runs from the zone entering at the bottom to leaving at the top. */
export type StormMeasure = "pinned" | "progress" | "through";

/** Front distance at the start; progress where it reaches the camera and where the back passes; slab thickness. */
const S0 = 1750;
const P_START = 0.02;
const P_HIT = 0.4;
const P_OUT = 0.6;
const THICK = 600;
/** Pass reach and dust density. */
const REACH = 260;
const SIGMA = 0.024;
const DEG = Math.PI / 180;
const FLASH = new THREE.Color(0.62, 0.74, 1.0);

const ZONES: Record<StormWhich, { section: SectionName; prev: SectionName; next: SectionName; side: number }> = {
  A: { section: "stormA", prev: "experience", next: "work", side: 1 },
  B: { section: "stormB", prev: "work", next: "contact", side: -1 },
};

/** Sheets per tier: skirts roll ahead of the front, the wall rises behind it, towers loom over the back. */
function sheetsFor(level: number): SheetSpec[] {
  const all: (SheetSpec & { min: number })[] = [
    // Stacked transparent sheets are the wall's whole cost (overdraw): low 2, medium 3, high 4, ultra 6.
    { offset: -15, height: 95, seed: 0.71, kind: 0, alpha: 0.9, min: 1 },
    { offset: 0, height: 430, seed: 1.37, kind: 1, alpha: 1, min: 0 },
    { offset: 160, height: 660, seed: 3.05, kind: 1, alpha: 1, min: 3 },
    { offset: 340, height: 840, seed: 4.47, kind: 1, alpha: 1, min: 2 },
    { offset: 440, height: 1000, seed: 5.29, kind: 2, alpha: 0.95, min: 3 },
    { offset: 540, height: 1160, seed: 6.11, kind: 2, alpha: 0.9, min: 0 },
  ];
  return all.filter((s) => level >= s.min).map(({ offset, height, seed, kind, alpha }) => ({ offset, height, seed, kind, alpha }));
}

const octavesFor = (level: number) => (level >= 3 ? 4 : level >= 1 ? 3 : 2);

function desaturate(c: THREE.Color, k: number) {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  c.r += (l - c.r) * k;
  c.g += (l - c.g) * k;
  c.b += (l - c.b) * k;
}

/** Distance of the front ahead of the camera at progress p: a fast approach, then slower through the dust. */
export function frontAt(p: number) {
  if (p < P_HIT) return S0 * (P_HIT - p) / (P_HIT - P_START);
  return (-THICK * (p - P_HIT)) / (P_OUT - P_HIT);
}
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class StormSystem implements System, StormApi {
  readonly name = "storm";
  measure: StormMeasure = "through";
  intensity = 0;
  inside = 0;
  progress = 0;
  which: StormWhich | null = null;
  private ctx!: Ctx;
  private wall: StormWall | null = null;
  private pass: StormPass | null = null;
  private removePass: (() => void) | null = null;
  private particles: StormParticles | null = null;
  private lightning: Lightning | null = null;
  private sheets: SheetSpec[] = [];
  private overrides: Record<StormWhich, number | null> = { A: null, B: null };
  private active: Record<StormWhich, boolean> = { A: false, B: false };
  private depth: THREE.DepthTexture | null = null;
  /** The storm's frame: anchor on the sand, the direction it comes from, and along its front. */
  private origin = new THREE.Vector3();
  private ahead = new THREE.Vector3(0, 0, -1);
  private along = new THREE.Vector3(1, 0, 0);
  /** Distance of the front ahead of the camera (negative once it has passed the camera). */
  private rel = S0;
  /** The camera's and the front's position along `ahead` (world units from the anchor). */
  private camAhead = 0;
  private front = S0;
  private approach = 0;
  /** The front is close (the last ~600 units): the air thickens. */
  private close = 0;
  private lookAt = new THREE.Vector3();
  private core = 0;
  private haze = 0;
  private veil = 0;
  private gritAmt = 0;
  private nextStrike = 1;
  private forceStrike = false;
  private entryStrikes = 0;
  private debrisAcc = 0;
  private flash = 0;
  private flashPos = new THREE.Vector3();
  private lastFade = new Map<SectionName, number>();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private top = new THREE.Vector3();
  private bottom = new THREE.Vector3();
  private dustLit = new THREE.Color();
  private dustDark = new THREE.Color();
  private fallbackLit = new THREE.Color("#c48a55");
  private fallbackDark = new THREE.Color("#3d2416");

  init(ctx: Ctx) {
    this.ctx = ctx;
    const q = ctx.quality.budget;
    this.sheets = sheetsFor(q.level);
    if (!ctx.reduced) {
      this.wall = new StormWall(ctx.atmosphere.uniforms, octavesFor(q.level));
      ctx.scene.add(this.wall.mesh);
      this.lightning = new Lightning(ctx.atmosphere.uniforms.uFogDensity);
      ctx.scene.add(this.lightning.mesh);
      this.particles = new StormParticles(ctx.view, 2800, 48);
      this.applyCounts(q);
    }
    this.pass = new StormPass(q.level >= 1);
    this.pass.camera = ctx.camera.camera;
    if (this.particles) this.pass.overlay.add(this.particles.puffs, this.particles.grit);
    if (this.lightning) this.pass.overlay.add(this.lightning.overlay);
    this.removePass = ctx.post.add(this.pass);
    this.pass.warm(ctx.renderer);
    ctx.api.provide("storm", this);
  }

  private applyCounts(q: QualityBudget) {
    this.particles?.setCounts([400, 900, 1800, 2800][q.level], [0, 12, 28, 48][q.level]);
  }

  setOverride(which: StormWhich, p: number | null) {
    this.overrides[which] = p;
    this.ctx?.requestFrame();
  }

  strike() {
    this.forceStrike = true;
  }

  /** Zone progress for a storm, honouring an override. */
  private zoneProgress(f: Frame, which: StormWhich) {
    const o = this.overrides[which];
    if (o !== null) return o;
    const z = f.scroll.sections[ZONES[which].section];
    if (!z.el || z.height <= 0) return 0;
    return z[this.measure];
  }

  update(f: Frame) {
    const ctx = this.ctx;
    let run: StormWhich | null = null;
    let p = 0;
    for (const which of ["A", "B"] as const) {
      const zp = this.zoneProgress(f, which);
      const on = zp > 0.02 && zp < 0.98;
      if (on !== this.active[which]) {
        this.active[which] = on;
        if (on) {
          this.anchor(which, f);
          ctx.events.emit("stormStart", { which });
        } else {
          this.fades(which, 1, 1);
          ctx.events.emit("stormEnd", { which });
        }
      }
      if (on) {
        run = which;
        p = zp;
      }
    }
    this.which = run;
    this.progress = p;
    if (!run) {
      this.idle();
      return;
    }
    const sky: SkyApi | undefined = ctx.api.get("sky");

    if (f.reduced) {
      // A calm crossfade through dust: no wall, no lightning, nothing moves.
      const bell = smoothstep(0.2, P_HIT, p) * (1 - smoothstep(P_OUT, 0.8, p));
      this.inside = bell;
      this.intensity = bell;
      this.approach = 0;
      this.core = 0;
      this.haze = bell * 0.97;
      this.veil = 0;
      this.gritAmt = 0;
      this.flash = 0;
      this.rel = 1e5;
      this.fades(run, 1 - smoothstep(0.22, 0.38, p), smoothstep(0.62, 0.78, p));
      this.dustColors(0);
      sky?.setSunGlow("storm", 1 - bell);
      ctx.bus.storm.set(Math.round(bell * 100) / 100);
      if (this.pass) this.pass.enabled = bell > 0.002;
      return;
    }

    // The front closes in with progress, measured from the camera, so the timing holds however the camera moves
    // between its stops. d is how deep inside the slab the camera is.
    this.rel = frontAt(p);
    this.front = this.camAhead + this.rel;
    const d = -this.rel;
    const gap = this.rel;
    this.approach = smoothstep(S0 * 0.9, 120, gap);
    this.inside = smoothstep(-40, 30, d) * (1 - smoothstep(THICK - 90, THICK + 40, d));
    this.core = smoothstep(0, 160, d) * (1 - smoothstep(380, 560, d));
    this.haze = 0.5 * smoothstep(THICK * 0.55, THICK, d) * (1 - smoothstep(THICK, THICK + 500, d));
    this.close = smoothstep(600, 80, gap);
    // In the dark core the view goes completely: that is where the light changes.
    this.veil = this.core * 0.9;
    this.gritAmt = Math.max(this.inside, smoothstep(260, 15, gap) * 0.55, this.haze * 0.5);
    this.intensity = Math.min(1, Math.max(this.inside, this.approach * 0.3, this.haze));

    // The content either side fades into the dust, and the next section forms out of it.
    this.fades(run, 1 - smoothstep(0.25, 0.37, p), smoothstep(0.62, 0.8, p));

    // Lightning: now and then in the approaching wall, a crackling barrage inside, a few as it leaves.
    const rate = (this.approach > 0.12 && d < 0 ? 0.5 : 0) + this.inside * 1.35 + (this.haze > 0.15 ? 0.25 : 0);
    this.nextStrike -= f.dt;
    // Two bolts are certain: one as the dust swallows the camera, one in the dark core.
    if ((this.entryStrikes === 0 && d > 50) || (this.entryStrikes === 1 && d > 260 && d < 420)) {
      this.entryStrikes++;
      this.forceStrike = true;
    }
    if (this.lightning && f.dt > 0 && (this.forceStrike || (rate > 0.05 && this.nextStrike <= 0))) {
      this.forceStrike = false;
      this.nextStrike = Math.min(4, Math.max(0.12, -Math.log(Math.max(1e-3, Math.random())) / Math.max(rate, 0.05)));
      this.spawnBolt(f, d);
    }
    const fl = this.lightning ? this.lightning.update(f.time) : null;
    this.flash = fl ? fl.intensity : 0;
    if (fl && fl.intensity > 0) this.flashPos.copy(fl.position);

    this.debris(f, gap);
    this.dustColors(this.inside);
    this.modulateLight(sky);
    this.lookAtWall(p);
    // The wind buffets the camera inside the dust.
    ctx.camera.setShakeFloor(this.name, 0.22 * this.inside);
    ctx.ground.fillRate = 1 + 3 * Math.max(this.inside, this.approach * 0.4);
    ctx.bus.storm.set(Math.round(this.intensity * 100) / 100);
    if (this.pass) this.pass.enabled = (gap < REACH + 20 || this.haze > 0.002) && !perfOff.has("pass");
    if (this.wall) {
      const fade = smoothstep(0.02, 0.08, p) * (1 - smoothstep(0.9, 0.98, p));
      this.wall.uniforms.uFade.value = fade;
      this.wall.uniforms.uCloseFade.value = gap > -30 ? smoothstep(160, 90, gap) : 0;
      // Deep in the dust the wall cannot be seen: skip its overdraw until the back is close behind us.
      this.wall.mesh.visible = fade > 0.001 && (d < 30 || d > THICK - 60) && d < THICK + 400 && !perfOff.has("wall");
    }
  }

  /**
   * Turn the shot toward the oncoming wall (the scroll camera faces the dunes, the wall comes from the side) and lift
   * it so the wall towers in frame; hand the camera back inside the dust, before the next section shows.
   */
  private lookAtWall(p: number) {
    const director = this.ctx.camera;
    const ramp = smoothstep(0.03, 0.26, p) * (1 - smoothstep(0.44, 0.58, p));
    if (ramp <= 0.001) {
      director.look(this.name, this.lookAt, 0, 0);
      return;
    }
    const C = director.camera.position;
    const yaw = director.base.yaw;
    let dx = this.ahead.x * 0.8 - Math.sin(yaw) * 0.2;
    let dz = this.ahead.z * 0.8 - Math.cos(yaw) * 0.2;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const k = Math.max(dx * this.ahead.x + dz * this.ahead.z, 0.3);
    const dist = Math.max(this.rel, 80) / k;
    // A little way up the wall, but never so steep that the horizon leaves the frame.
    const elev = Math.min(14 * DEG, Math.atan2(this.origin.y + 240 - C.y, dist));
    this.lookAt.set(C.x + dx * dist, C.y + Math.tan(elev) * dist, C.z + dz * dist);
    director.look(this.name, this.lookAt, 0.55 * ramp, 0.7 * ramp);
  }

  /** Take the storm's bearing from the camera as it starts: from the right for A, from the left for B. */
  private anchor(which: StormWhich, f: Frame) {
    const ctx = this.ctx;
    const cam = ctx.camera.camera;
    const src = ctx.camera.pose.yaw - ZONES[which].side * 52 * DEG;
    this.origin.set(cam.position.x, ctx.ground.height(cam.position.x, cam.position.z), cam.position.z);
    this.ahead.set(-Math.sin(src), 0, -Math.cos(src));
    this.along.set(-this.ahead.z, 0, this.ahead.x);
    this.camAhead = 0;
    this.nextStrike = rand(0.6, 1.6);
    this.entryStrikes = 0;
    if (this.wall) {
      const u = this.wall.uniforms;
      (u.uOrigin.value as THREE.Vector3).copy(this.origin);
      (u.uAhead.value as THREE.Vector3).copy(this.ahead);
      (u.uAlong.value as THREE.Vector3).copy(this.along);
    }
    // Depth-aware dust needs the scene depth: allocated once, on the first storm.
    if (!this.depth && !f.reduced && !perfOff.has("depth")) this.depth = ctx.post.depthTexture;
  }

  private idle() {
    const ctx = this.ctx;
    if (this.intensity !== 0 || this.flash !== 0 || (this.pass && this.pass.enabled)) {
      this.intensity = 0;
      this.inside = 0;
      this.haze = 0;
      this.flash = 0;
      ctx.bus.storm.set(0);
      ctx.ground.fillRate = 1;
      const sky: SkyApi | undefined = ctx.api.get("sky");
      sky?.setSunGlow("storm", 1);
      sky?.setFlash("storm", 0);
      ctx.camera.look(this.name, this.lookAt, 0, 0);
      ctx.camera.setShakeFloor(this.name, 0);
      this.lightning?.clear();
    }
    if (this.pass) this.pass.enabled = false;
    if (this.wall) this.wall.mesh.visible = false;
  }

  /** Fade the zones either side; DOM writes only when a value moves. */
  private fades(which: StormWhich, prevOpacity: number, nextOpacity: number) {
    const z = ZONES[which];
    this.fade(z.prev, prevOpacity);
    this.fade(z.next, nextOpacity);
  }

  private fade(section: SectionName, o: number) {
    const v = Math.round(o * 200) / 200;
    if (this.lastFade.get(section) === v) return;
    this.lastFade.set(section, v);
    this.ctx.dom.setFade(this.name, section, v);
  }

  /** Dust colours under the light right now: the day-night preset's dust, lit by the atmosphere. */
  private dustColors(inside: number) {
    const atm = this.ctx.atmosphere;
    const sky: SkyApi | undefined = this.ctx.api.get("sky");
    const p = sky?.preset;
    const lit = p ? p.dust.lit : this.fallbackLit;
    const dark = p ? p.dust.dark : this.fallbackDark;
    const sun = atm.sun;
    const amb = atm.ambient;
    const k = sun.intensity * (0.085 - 0.05 * inside);
    this.dustLit.setRGB(lit.r * (sun.color.r * k + amb.r * 1.5), lit.g * (sun.color.g * k + amb.g * 1.5), lit.b * (sun.color.b * k + amb.b * 1.5));
    const kd = sun.intensity * 0.02;
    this.dustDark.setRGB(dark.r * (amb.r * 2.2 + sun.color.r * kd), dark.g * (amb.g * 2.2 + sun.color.g * kd), dark.b * (amb.b * 2.2 + sun.color.b * kd));
    // Dust scatters the light grey: a red dusk sun still reads as brown dust, not red paint.
    desaturate(this.dustLit, 0.35);
    desaturate(this.dustDark, 0.25);
    if (this.wall) {
      (this.wall.uniforms.uDustAlb.value as THREE.Color).copy(lit);
      (this.wall.uniforms.uDustDark.value as THREE.Color).copy(dark);
    }
  }

  /** Dust in the air dims and tints the light, and flashes light everything. Runs after day-night set the base. */
  private modulateLight(sky: SkyApi | undefined) {
    const atm = this.ctx.atmosphere;
    const a = this.approach;
    const ins = this.inside;
    const near = this.close;
    atm.fog.density *= 1 + 2.2 * near * (1 - ins) + 1.2 * ins + 1.2 * this.haze;
    atm.fog.color.lerp(this.dustLit, Math.min(0.7, 0.5 * near + 0.15 * a + 0.4 * this.haze));
    atm.fog.tint = Math.max(atm.fog.tint, Math.min(0.85, 0.6 * near + 0.2 * a + 0.6 * this.haze));
    atm.sun.intensity *= Math.max(0.12, 1 - 0.25 * a - 0.6 * ins - 0.25 * this.haze);
    const fl = this.flash;
    if (fl > 0) {
      atm.ambient.r += FLASH.r * fl * 0.3;
      atm.ambient.g += FLASH.g * fl * 0.3;
      atm.ambient.b += FLASH.b * fl * 0.3;
    }
    sky?.setSunGlow("storm", 1 - Math.min(1, Math.max(a * 0.45, ins, this.haze, this.veil)));
    sky?.setFlash("storm", fl * 0.22);
  }

  /**
   * A bolt where it will be seen: inside the approaching wall, ahead in the dust while we are in it, or in the back
   * of the wall as it leaves. Outside the dust the bolt goes where a ray through the frame meets the wall.
   */
  private spawnBolt(f: Frame, d: number) {
    const ctx = this.ctx;
    const light = this.lightning;
    if (!light) return;
    const cam = ctx.camera.camera;
    const C = cam.position;
    const g = ctx.ground.height;
    const yaw = ctx.camera.pose.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const tanX = Math.tan((cam.fov * DEG) / 2) * cam.aspect;
    const inDust = d >= 0 && d <= THICK;
    const crawler = Math.random() < (inDust ? 0.35 : 0.25);
    let x = 0;
    let z = 0;
    if (inDust) {
      const dist = rand(70, 220);
      const sx = rand(-0.8, 0.8) * tanX;
      x = C.x + (fx + rx * sx) * dist;
      z = C.z + (fz + rz * sx) * dist;
    } else {
      // Ahead coordinate to hit: in the front half coming in, in the back half going out.
      const target = d < 0 ? this.front + rand(90, 360) : this.front + THICK - rand(60, 300);
      const need = target - this.camAhead;
      let found = false;
      for (let tries = 0; tries < 5 && !found; tries++) {
        const sx = rand(-0.85, 0.85) * tanX;
        let dx = fx + rx * sx;
        let dz = fz + rz * sx;
        const len = Math.hypot(dx, dz);
        dx /= len;
        dz /= len;
        const k = dx * this.ahead.x + dz * this.ahead.z;
        if (Math.abs(k) < 0.12) continue;
        const t = need / k;
        if (t < 80 || t > 2600) continue;
        x = C.x + dx * t;
        z = C.z + dz * t;
        found = true;
      }
      if (!found) return;
    }
    const gy = g(x, z);
    if (inDust) {
      this.top.set(x, Math.max(C.y, gy) + rand(90, 260), z);
      if (crawler) this.bottom.set(x + rand(-160, 160), this.top.y - rand(20, 90), z + rand(-160, 160));
      else this.bottom.set(x + rand(-30, 30), gy - 2, z + rand(-30, 30));
    } else {
      this.top.set(x, gy + rand(260, 620), z);
      if (crawler) this.bottom.set(x, gy + rand(140, 380), z).addScaledVector(this.along, rand(-1, 1) * rand(180, 420));
      else this.bottom.set(x + rand(-60, 60), gy - 2, z + rand(-60, 60));
    }
    const intensity = rand(0.6, 1);
    if (light.strike(this.top, this.bottom, f.time, intensity, crawler)) ctx.events.emit("stormLightning", { intensity });
  }

  /** Dust kicked off the base of the front into the shared sand pool while the front is near and in view. */
  private debris(f: Frame, gap: number) {
    if (gap < 40 || gap > 1100 || f.dt <= 0 || perfOff.has("debris")) return;
    const ctx = this.ctx;
    this.debrisAcc += 26 * f.quality.particleScale * f.dt;
    const n = Math.floor(this.debrisAcc);
    this.debrisAcc -= n;
    if (n <= 0) return;
    const cam = ctx.camera.camera;
    const camLat = this.w.copy(cam.position).sub(this.origin).dot(this.along);
    const tanX = Math.tan((cam.fov * DEG) / 2) * cam.aspect;
    const g = ctx.ground.height;
    const spread = tanX * Math.max(gap, 60) * 1.4;
    for (let i = 0; i < n; i++) {
      const depth = this.front + rand(-40, 30);
      const lat = camLat + rand(-1, 1) * spread;
      const x = this.origin.x + this.ahead.x * depth + this.along.x * lat;
      const z = this.origin.z + this.ahead.z * depth + this.along.z * lat;
      const sp = rand(14, 32);
      ctx.sand.emit(f.time - rand(0, f.dt), x, g(x, z) + rand(0, 8), z, -this.ahead.x * sp, rand(2, 7), -this.ahead.z * sp, rand(3, 5), rand(8, 18), 1, 0.35, 0.75);
    }
  }

  /** Camera-relative placement, once the camera is resolved. */
  lateUpdate(f: Frame) {
    if (!this.which) return;
    const cam = this.ctx.camera.camera;
    const rel = this.v.copy(cam.position).sub(this.origin);
    this.camAhead = rel.dot(this.ahead);
    this.front = this.camAhead + this.rel;
    const lateral = rel.dot(this.along);

    if (this.wall && this.wall.mesh.visible) {
      this.wall.uniforms.uLateral.value = lateral;
      this.wall.layout(this.sheets, this.front, this.camAhead);
      (this.wall.uniforms.uFlash.value as THREE.Vector4).set(this.flashPos.x, this.flashPos.y, this.flashPos.z, this.flash * 1.1);
    }

    const pass = this.pass;
    if (!pass || !pass.enabled) return;
    const u = pass.uniforms;
    const tanY = Math.tan((cam.fov * DEG) / 2);
    (u.uTanFov.value as THREE.Vector2).set(tanY * cam.aspect, tanY);
    (u.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
    (u.uCamRot.value as THREE.Matrix3).setFromMatrix4(cam.matrixWorld);
    (u.uAhead.value as THREE.Vector3).copy(this.ahead);
    u.uCamAhead.value = this.camAhead;
    u.uFront.value = f.reduced ? 1e5 : this.front;
    u.uThick.value = THICK;
    u.uReach.value = REACH;
    u.uSigma.value = SIGMA;
    u.tDepth.value = this.depth;
    u.uHasDepth.value = this.depth ? 1 : 0;
    (u.uDustLit.value as THREE.Color).copy(this.dustLit);
    (u.uDustDark.value as THREE.Color).copy(this.dustDark);
    u.uDark.value = 0.95 * this.core;
    u.uHaze.value = Math.max(this.haze, this.veil);
    u.uStreaks.value = f.reduced ? 0 : this.inside * 0.8 + this.approach * 0.12;
    // Screen-space wind: where the storm's wind (toward -ahead) runs across the frame, a little downward.
    const e = cam.matrixWorld.elements;
    const wx = -(this.ahead.x * e[0] + this.ahead.z * e[2]);
    const wy = -(this.ahead.x * e[4] + this.ahead.z * e[6]) - 0.12;
    (u.uWind.value as THREE.Vector2).set(wx, wy).normalize();
    const fl = u.uFlash.value as THREE.Vector4;
    if (this.flash > 0) {
      const s = this.w.copy(this.flashPos).project(cam);
      const onScreen = s.z < 1 && Math.abs(s.x) < 1.5 && Math.abs(s.y) < 1.5;
      fl.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, this.flash * (onScreen ? 1.2 : 0.6), 0.32);
    } else fl.z = 0;

    const pt = this.particles;
    if (pt) {
      const pu = pt.uniforms;
      pu.uTime.value = f.time;
      (pu.uWind.value as THREE.Vector3).set(-this.ahead.x * 70, -3, -this.ahead.z * 70);
      pu.uAmount.value = this.gritAmt;
      (pu.uLit.value as THREE.Color).copy(this.dustLit).multiplyScalar(1.6);
      (pu.uDark.value as THREE.Color).copy(this.dustDark);
      (pu.uFlash.value as THREE.Color).copy(FLASH).multiplyScalar(this.flash * 0.45);
      (pu.uRes.value as THREE.Vector2).copy(u.uRes.value as THREE.Vector2);
      (pu.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
      pu.tDepth.value = this.depth;
      pt.puffs.visible = this.depth !== null && (this.inside > 0.01 || this.haze > 0.05) && !perfOff.has("puffs");
      pt.grit.visible = this.depth !== null && this.gritAmt > 0.01 && !perfOff.has("grit");
    }
    const lt = this.lightning;
    if (lt) {
      const ou = lt.overlayUniforms;
      const gain = Math.min(1, this.inside * 0.9 + this.haze * 0.5);
      ou.uGain.value = gain;
      ou.tDepth.value = this.depth;
      (ou.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
      lt.overlay.visible = this.depth !== null && gain > 0.01 && !perfOff.has("bolt");
      if (perfOff.has("bolt")) lt.mesh.visible = false;
    }
  }

  resize(w: number, h: number) {
    this.lightning?.setResolution(w, h);
  }

  setQuality(q: QualityBudget) {
    this.sheets = sheetsFor(q.level);
    this.wall?.setOctaves(octavesFor(q.level));
    this.pass?.setBlur(q.level >= 1);
    this.applyCounts(q);
    this.pass?.warm(this.ctx.renderer);
  }

  dispose() {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const which of ["A", "B"] as const) {
      if (this.active[which]) ctx.events.emit("stormEnd", { which });
      this.active[which] = false;
    }
    ctx.dom.dropOwner(this.name);
    ctx.camera.dropOwner(this.name);
    ctx.bus.storm.set(0);
    ctx.ground.fillRate = 1;
    const sky: SkyApi | undefined = ctx.api.get("sky");
    sky?.setSunGlow("storm", 1);
    sky?.setFlash("storm", 0);
    this.removePass?.();
    this.removePass = null;
    this.pass = null;
    if (this.wall) {
      ctx.scene.remove(this.wall.mesh);
      this.wall.dispose();
      this.wall = null;
    }
    if (this.lightning) {
      ctx.scene.remove(this.lightning.mesh);
      this.lightning.dispose();
      this.lightning = null;
    }
    this.particles?.dispose();
    this.particles = null;
  }
}
