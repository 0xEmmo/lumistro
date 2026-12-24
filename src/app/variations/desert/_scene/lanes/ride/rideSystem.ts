import * as THREE from "three";
import { PRIORITY } from "../../core/camera";
import type { ClickInfo, Ctx, Frame, ProjectInfo, QualityBudget, System } from "../../core/types";
import { fontsReady, pageFonts } from "./carve";
import { createPrimers, Monolith, SLAB, type StoneDeps } from "./monolith";
import { buildRoute, distanceAt, makePoint, PROGRESS, samplePoint, stopAt, type RideRoute } from "./route";
import { rideFly, rideHover } from "./rideBus";
import { RideWorm, WORM } from "./rideWorm";
import { RideSpray } from "./spray";

/*
 * #1 The worm ride (3D side). Through the work zone the camera rides the back of a colossal worm surfing
 * half-submerged across the dunes at dusk. Scroll drives it along a fixed route (route.ts) through a spring, so it
 * surges between stops and glides past each project monolith while the panel shows that project. The monoliths rise
 * out of the sand ahead of the rider, shed their sand and stand carrying the work; clicking one opens its case study.
 * In spice vision each one shows its outcomes overhead. At the end the rest of the work stands in a ring around the
 * spice eruption, the worm dives and the camera lifts off its back.
 *
 * Reads: f.scroll.sections.work.pinned (progress), bus.rideList (list mode), atmosphere.trance, the mapFlyTo event.
 * Writes: the "ride" camera request (PRIORITY.ride) and a "mapFly" request during a map jump; bus.rideIndex and
 * bus.rideProgress; events rideEnter, rideProject, rideExit; ground stamps (wake, foot rings); ctx.sand grains.
 * Provides ctx.api "ride" (state for the score, the eruption's spot, the worm's head).
 */

export interface RideApi {
  /** The camera is (or is blending onto) the worm. */
  readonly active: boolean;
  /** Smoothed ride progress 0..1 (the work zone's pinned progress). */
  readonly progress: number;
  /** Rider speed along the route in world units per second, and normalised 0..1. */
  readonly speed: number;
  readonly speed01: number;
  /** The worm's head (world), and whether it is under the sand at the end of the ride. */
  readonly head: THREE.Vector3;
  readonly dived: boolean;
  /** The centre of the ring of stones where the ride ends: the spice eruption's spot, on the static dunes. */
  readonly eruption: THREE.Vector3;
  /** Index into ctx.dom.projects of the project being passed, or -1. */
  readonly index: number;
}

declare module "../../core/types" {
  interface SystemApis {
    ride: RideApi;
  }
}

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** The camera sits this far behind the worm's tip, on its back. */
const CAM_BACK = 4.2 * WORM.R;
/** Spring on the scroll progress (rad/s) and its top speed (progress per second). */
const SPRING = 4.2;
const MAX_RATE = 0.55;
/** Speed that counts as flat out (world units per second). */
const FULL_SPEED = 650;

/** Spray kinds. */
const GRAIN = 0;
const VEIL = 1;

export class RideSystem implements System, RideApi {
  readonly name = "ride";
  active = false;
  progress = 0;
  speed = 0;
  speed01 = 0;
  readonly head = new THREE.Vector3();
  dived = false;
  readonly eruption = new THREE.Vector3();
  index = -1;

  private ctx!: Ctx;
  private route!: RideRoute;
  private projects: readonly ProjectInfo[] = [];
  private worm: RideWorm | null = null;
  private spray: RideSpray | null = null;
  private stones: Monolith[] = [];
  /** Stop number of each stone (featured k = stop k; ring stones share the ring stop). */
  private stoneStop: number[] = [];
  private blank: THREE.DataTexture | null = null;
  private primers: { group: THREE.Group; dispose(): void } | null = null;
  private fonts: { display: string; body: string } | null = null;
  private fontsOk = false;
  private level = 2;
  private particleScale = 1;

  private p = 0;
  private pv = 0;
  private s = 0;
  private prevS = 0;
  private stop = -1;
  private wakeS = -1e9;
  private wake = 0;
  private flying = false;
  private flyFrom = 0;
  private flyTo = 0;
  private flyTime = 0;
  private hovered = -1;
  private cursorSet = false;
  private yawS = 0;
  private pitchS = 0;
  private rollS = 0;
  private posS = new THREE.Vector3();
  private poseInit = false;
  private time = 0;
  private endT = 0;
  private unsubs: (() => void)[] = [];

  private pt = makePoint();
  private pt2 = makePoint();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private pose = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 0 };
  private fly = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 0 };
  private centerAt = (u: number, out: THREE.Vector3) => this.wormCenter(this.s + CAM_BACK - u, u, out);

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.projects = ctx.dom.projects;
    const featured = this.projects.filter((p) => p.featured).length;
    const rest = this.projects.length - featured;
    this.route = buildRoute(featured, rest);
    this.eruption.set(this.route.ringX, ctx.ground.height(this.route.ringX, this.route.ringZ), this.route.ringZ);
    this.level = ctx.quality.budget.level;
    this.particleScale = ctx.quality.budget.particleScale;
    this.blank = new THREE.DataTexture(new Uint8Array([20, 14, 10, 255]), 1, 1);
    this.blank.needsUpdate = true;

    const deps: StoneDeps = {
      atmosphere: ctx.atmosphere.uniforms,
      ground: ctx.ground.height,
      // Stone grains and sheets go to the ride's spray (lit for this low sun); kind 0 grain, else a veil.
      emit: (t, x, y, z, vx, vy, vz, life, size, kind, drag, alpha = 1) => {
        if (kind === 0) this.spray?.emit(t, x, y, z, vx, vy, vz, life, size, GRAIN, drag, alpha);
        else this.spray?.emit(t, x, y, z, vx, vy, vz, life, size * (kind === 1 ? 0.45 : 0.8), VEIL, drag, alpha * (kind === 1 ? 0.3 : 0.6));
      },
      stamp: (kind, x, z, r, strength, angle) => ctx.ground.stamp(kind, x, z, r, strength, angle),
      texture: (url, onLoad) => ctx.dom.texture(url, onLoad),
      release: (url) => ctx.dom.release(url),
    };
    const seg = this.segments(ctx.quality.budget);
    this.route.stops.forEach((st) => {
      if (st.kind !== "monolith") return;
      const project = this.projects[st.project];
      if (!project) return;
      const m = new Monolith(deps, project, { x: st.x, z: st.z, yaw: st.yaw, scale: 1, seed: 11 + st.k * 7, order: st.k + 1, seg }, this.blank!);
      this.stones.push(m);
      this.stoneStop.push(st.k);
    });
    const ringStop = this.route.stops.length - 1;
    this.route.ring.forEach((r, i) => {
      const project = this.projects[r.project];
      if (!project) return;
      const m = new Monolith(deps, project, { x: r.x, z: r.z, yaw: r.yaw, scale: r.scale, seed: 101 + i * 13, order: r.project + 1, seg }, this.blank!);
      this.stones.push(m);
      this.stoneStop.push(ringStop);
    });
    for (const m of this.stones) {
      ctx.scene.add(m.group);
    }
    this.primers = createPrimers(deps, this.blank);
    ctx.scene.add(this.primers.group);

    this.makeWorm();
    this.spray = new RideSpray(ctx.atmosphere.uniforms, ctx.view, sprayCapacity(ctx.quality.budget));
    ctx.scene.add(this.spray.points);

    this.fonts = pageFonts(ctx.dom.root);
    void fontsReady(this.fonts.display).then(() => {
      // Re-read: next/font's variables are on the page root once its CSS has loaded.
      this.fonts = pageFonts(ctx.dom.root);
      this.fontsOk = true;
    });

    this.unsubs.push(
      ctx.input.onClick(this.onClick),
      ctx.events.on("mapFlyTo", ({ index }) => this.beginFly(index)),
      rideFly.subscribe((k) => {
        if (k >= 0) this.beginFly(k);
      }),
    );
    ctx.api.provide("ride", this);
  }

  /** Route distance of the rider (world units), for debugging and the lab. */
  get distance() {
    return this.s;
  }

  private segments(q: QualityBudget): [number, number, number] {
    const table: [number, number, number][] = [
      [30, 40, 5],
      [44, 58, 7],
      [64, 84, 10],
      [80, 104, 12],
    ];
    return table[q.level] ?? table[2];
  }

  private makeWorm() {
    this.worm?.dispose();
    this.worm = new RideWorm(this.ctx.atmosphere.uniforms, this.level);
    this.ctx.scene.add(this.worm.group);
  }

  setQuality(q: QualityBudget) {
    this.particleScale = q.particleScale;
    this.spray?.setCapacity(sprayCapacity(q));
    if (q.level !== this.level) {
      this.level = q.level;
      this.makeWorm();
    }
  }

  /* ---------------------------------------------------------------- frames */

  update(f: Frame) {
    const ctx = this.ctx;
    const sec = f.scroll.sections;
    const work = sec.work;
    this.time = f.time;
    const list = ctx.bus.rideList.value;
    const near =
      work.active ||
      (sec.stormA.active && sec.stormA.progress > 0.5) ||
      (sec.stormB.active && sec.stormB.progress < 0.5) ||
      (!sec.stormA.el && work.visible > 0.5) ||
      (!sec.stormB.el && work.visible > 0.5 && work.pinned > 0.5);
    const want = !f.reduced && !list && !!work.el && work.height > 0 && near;
    if (want && !this.active) this.enter(f);
    else if (!want && this.active) this.exit();
    if (!this.active) return;

    const dt = f.dt;
    // The progress follows the scroll on a critically damped spring with a speed limit: a jump is a fast ride.
    const target = work.pinned;
    const acc = SPRING * SPRING * (target - this.p) - 2 * SPRING * this.pv;
    this.pv = clamp(this.pv + acc * dt, -MAX_RATE, MAX_RATE);
    this.p += this.pv * dt;
    if (Math.abs(target - this.p) < 1e-5 && Math.abs(this.pv) < 1e-4) {
      this.p = target;
      this.pv = 0;
    }
    this.p = clamp(this.p, 0, 1);
    this.progress = this.p;
    this.prevS = this.s;
    this.s = distanceAt(this.route, this.p);
    const raw = dt > 0 ? (this.s - this.prevS) / dt : 0;
    this.speed += (raw - this.speed) * damp(6, dt);
    this.speed01 = clamp(Math.abs(this.speed) / FULL_SPEED, 0, 1);
    this.endT = sstep(PROGRESS.rest - 0.015, 0.99, this.p);
    this.dived = this.endT > 0.55;

    this.updateStops();
    this.updateWorm(f);
    this.updateStones(f);
    this.updateCamera(f);
    this.updateFly(f, target);
    this.updateParticles(f);
    this.updateWake();
    this.updateHover(f);

    ctx.bus.rideProgress.set(Math.round(this.p * 10000) / 10000);
    const terrain = ctx.api.get("terrain");
    if (terrain) {
      const pose = ctx.camera.pose;
      terrain.setCenter(pose.position.x - Math.sin(pose.yaw) * 160, pose.position.z - Math.cos(pose.yaw) * 160);
    }
  }

  lateUpdate() {
    this.spray?.flush();
    if (!this.active) return;
    const cam = this.ctx.camera.camera.position;
    const trance = this.ctx.atmosphere.trance;
    for (let i = 0; i < this.stones.length; i++) {
      const m = this.stones[i];
      m.updatePlate(cam, trance, m.group.visible && m.rise > 0.9);
    }
  }

  private enter(f: Frame) {
    this.active = true;
    this.p = f.scroll.sections.work.pinned;
    this.pv = 0;
    this.s = this.prevS = distanceAt(this.route, this.p);
    this.speed = 0;
    this.poseInit = false;
    this.wakeS = this.s + CAM_BACK;
    this.stop = -2;
    if (this.worm) this.worm.group.visible = true;
    this.ctx.events.emit("rideEnter");
  }

  private exit() {
    this.active = false;
    const ctx = this.ctx;
    ctx.camera.release("ride", { blend: 1.3 });
    ctx.camera.release("mapFly", { blend: 1.3 });
    this.flying = false;
    if (this.worm) this.worm.group.visible = false;
    for (const m of this.stones) {
      m.group.visible = false;
      m.setHover(0, 1);
      const plate = m.outcomeMesh;
      if (plate) plate.visible = false;
    }
    this.setHovered(-1);
    ctx.bus.rideIndex.set(-1);
    this.index = -1;
    this.stop = -1;
    ctx.api.get("terrain")?.setCenter(-10, -150);
    ctx.events.emit("rideExit");
  }

  /** The stop being passed: drives the panel (bus.rideIndex) and the score's cue (rideProject). */
  private updateStops() {
    const k = stopAt(this.route, this.p);
    if (k === this.stop) return;
    this.stop = k;
    const st = k >= 0 ? this.route.stops[k] : null;
    const index = st ? st.project : -1;
    this.index = index;
    this.ctx.bus.rideIndex.set(index);
    if (st) {
      const project = this.projects[index];
      if (project) this.ctx.events.emit("rideProject", { slug: project.slug, index });
    }
  }

  /* ------------------------------------------------------------------ worm */

  /**
   * The spine: on the smoothed swim line along the route, half under the sand, with humps rolling back along the
   * body (fixed to the ground as it swims through them, drifting backward over time so it never looks frozen).
   * `s` is route distance; `u` is body distance behind the tip.
   */
  private wormCenter(s: number, u: number, out: THREE.Vector3) {
    const R = WORM.R;
    const p = samplePoint(this.route, s, this.pt2);
    const t = this.time;
    const sway = Math.sin(s * 0.011 + t * 0.35) * 0.18 * R * sstep(0, 3 * R, u);
    const hump = Math.sin(((s + t * 26) * 2 * Math.PI) / (9 * R)) * 0.3 * R * sstep(1.2 * R, 4.5 * R, u);
    const headLift = 0.3 * R * (1 - sstep(0, 3 * R, u));
    const tailSink = 1.6 * R * sstep(WORM.length - 60, WORM.length, u);
    const dive = this.endT * 2.4 * R * sstep(-0.2, 0.6, this.endT);
    const y = p.swim - 0.36 * R + hump + headLift - tailSink - dive;
    // Right of the path is (-tz, tx).
    return out.set(p.x - p.tz * sway, y, p.z + p.tx * sway);
  }

  private updateWorm(f: Frame) {
    const worm = this.worm;
    if (!worm) return;
    worm.speed = this.speed01;
    worm.update(this.centerAt);
    this.head.set(worm.centers[0], worm.centers[1], worm.centers[2]);
    worm.group.visible = this.endT < 0.98;
    void f;
  }

  /* ---------------------------------------------------------------- stones */

  private updateStones(f: Frame) {
    const s = this.s;
    const route = this.route;
    let built = false;
    for (let i = 0; i < this.stones.length; i++) {
      const m = this.stones[i];
      const stop = route.stops[this.stoneStop[i]];
      let d: number;
      let rise: number;
      let reveal: number;
      if (stop.kind === "monolith") {
        d = stop.s - s;
        rise = 1 - sstep(330, 560, d);
        reveal = (1 - sstep(175, 320, d)) * 1.25;
      } else {
        const j = i - (this.stones.length - route.ring.length);
        d = route.end - s;
        const lag = j * 26;
        rise = 1 - sstep(430 - lag, 660 - lag, d);
        reveal = (1 - sstep(250 - lag * 0.5, 400 - lag * 0.5, d)) * 1.25;
      }
      // Build ahead of time (one per frame); hold textures only near the rider.
      if (!m.built && this.fontsOk && !built && d < 1700 && d > -900) {
        m.build(this.fonts!, i >= route.featured ? 0.7 : 1);
        const plate = m.outcomeMesh;
        if (plate) this.ctx.scene.add(plate);
        built = true;
      }
      if (!m.built) {
        m.group.visible = false;
        continue;
      }
      m.wantShot(d < 1500 && d > -700);
      m.rise = d < -900 ? 0 : rise;
      m.reveal = reveal;
      m.update(f.time, f.dt, this.particleScale);
    }
  }

  /* ---------------------------------------------------------------- camera */

  private updateCamera(f: Frame) {
    const ctx = this.ctx;
    const route = this.route;
    const R = WORM.R;
    const s = this.s;
    const p = samplePoint(route, s, this.pt);
    const dt = f.realDt;

    // Look along the route a little ahead, so turns lead the eye.
    let dx = 0;
    let dz = 0;
    for (let k = 0; k < 8; k++) {
      const q = samplePoint(route, s + 25 + k * 22, this.pt2);
      const w = 1 - k * 0.09;
      dx += q.tx * w;
      dz += q.tz * w;
    }
    let yaw = Math.atan2(-dx, -dz);

    // On the worm's back: above the body under the camera, riding its humps (softened).
    const back = this.wormCenter(s, CAM_BACK, this.v);
    const baseY = p.swim - 0.36 * R;
    // Riding the humps, softened, a little above the top of the body.
    let y = baseY + (back.y - baseY) * 0.6 + R * 2.6;
    const gx = p.x;
    const gz = p.z;
    // Keep clear of the dune under the camera and of crests just ahead.
    const hNow = ctx.ground.height(gx, gz);
    y = Math.max(y, hNow + 4.5);
    for (let d = 20; d <= 140; d += 20) {
      const h = ctx.ground.height(gx - Math.sin(yaw) * d, gz - Math.cos(yaw) * d);
      y = Math.max(y, h + 3 - d * 0.045);
    }

    // Pitch: a little down onto the head, following the swell ahead.
    const ahead = samplePoint(route, s + 90, this.pt2);
    let pitch = -12.5 * DEG + Math.atan2(ahead.swim - p.swim, 90) * 0.55;

    // Lean toward the monolith being approached, so it is framed while its panel is up.
    // Lean toward the stone: a third of the way on wide screens, almost onto it in portrait.
    const aspect = ctx.camera.aspect;
    const leanK = aspect < 1 ? 0.85 : aspect < 1.4 ? 0.5 : 0.32;
    const leanMax = (aspect < 1 ? 34 : aspect < 1.4 ? 18 : 12) * DEG;
    let lean = 0;
    let leanPitch = 0;
    let nearStone = 0;
    let plateUp = 0;
    for (let i = 0; i < route.featured && i < route.stops.length; i++) {
      const st = route.stops[i];
      const dAhead = st.s - s;
      if (dAhead < -60 || dAhead > 480) continue;
      const w = sstep(470, 230, dAhead);
      const fade = 1 - sstep(60, -40, dAhead);
      const tx = st.x - gx;
      const tz = st.z - gz;
      const a = wrap(Math.atan2(-tx, -tz) - yaw);
      lean += clamp(a, -40 * DEG, 40 * DEG) * leanK * w * fade;
      const dist = Math.hypot(tx, tz);
      leanPitch += (Math.atan2(SLAB.h * 0.5 - (y - ctx.ground.height(st.x, st.z)), dist) - pitch) * 0.18 * w * fade;
      if (w * fade > nearStone) {
        nearStone = w * fade;
        // The angle up to the top of the outcome plate that floats over this stone in spice vision.
        plateUp = Math.atan2(ctx.ground.height(st.x, st.z) + SLAB.h + 44 - y, dist);
      }
    }
    yaw += clamp(lean, -leanMax, leanMax);
    pitch += clamp(leanPitch, -6 * DEG, 8 * DEG);
    // Spice vision: look up just enough to frame the outcomes floating over the stone.
    const tr = ctx.atmosphere.trance * nearStone;
    if (tr > 0) pitch += clamp(plateUp - ((ctx.camera.autoFov + 9) * 0.5 - 4) * DEG - pitch, 3 * DEG, 14 * DEG) * tr;

    // The end: the worm sinks away and the camera lifts off its back, turning onto the ring of stones.
    let px = gx;
    let pz = gz;
    if (this.endT > 0) {
      const e = this.endT;
      const lift = sstep(0, 1, e);
      y += 24 * lift;
      px -= p.tx * 34 * lift;
      pz -= p.tz * 34 * lift;
      const tx = route.ringX - px;
      const tz = route.ringZ - pz;
      yaw += wrap(Math.atan2(-tx, -tz) - yaw) * 0.85 * lift;
      const ringY = this.eruption.y + 42;
      pitch += (Math.atan2(ringY - y, Math.hypot(tx, tz)) - pitch) * 0.7 * lift;
    }

    // Bank into the turns at speed.
    const roll = clamp(-p.curve * this.speed * this.speed * 0.0021, -7 * DEG, 7 * DEG);

    // Smooth the shot (frame-rate independent); first frame snaps.
    if (!this.poseInit) {
      this.poseInit = true;
      this.posS.set(px, y, pz);
      this.yawS = yaw;
      this.pitchS = pitch;
      this.rollS = roll;
    } else {
      const k = damp(9, dt);
      this.posS.x += (px - this.posS.x) * damp(30, dt);
      this.posS.z += (pz - this.posS.z) * damp(30, dt);
      this.posS.y += (y - this.posS.y) * damp(7, dt);
      this.yawS += wrap(yaw - this.yawS) * k;
      this.pitchS += (pitch - this.pitchS) * damp(5, dt);
      this.rollS += (roll - this.rollS) * damp(3, dt);
    }
    // A slow rock from the swimming body.
    const rock = Math.sin(f.time * 1.3) * 0.5 * DEG * (1 - this.endT);
    const pose = this.pose;
    pose.position.copy(this.posS);
    pose.yaw = this.yawS;
    pose.pitch = this.pitchS + Math.sin(f.time * 0.9) * 0.25 * DEG;
    pose.roll = this.rollS + rock;
    pose.fov = ctx.camera.autoFov + 9 + 6 * this.speed01;
    ctx.camera.request("ride", pose, PRIORITY.ride, { blend: 1.4, parallax: 0.45 });
    ctx.camera.setShakeFloor(this.name, this.speed01 > 0.15 ? 0.05 + this.speed01 * 0.12 : 0);
  }

  /** A map jump: the camera climbs off the worm into an aerial run along the route, and settles back at the site. */
  private beginFly(stopIndex: number) {
    if (!this.active || !this.route.stops[stopIndex]) return;
    this.flying = true;
    this.flyFrom = this.p;
    this.flyTo = this.route.stops[stopIndex].progress;
    this.flyTime = 0;
  }

  private updateFly(f: Frame, target: number) {
    const ctx = this.ctx;
    if (!this.flying) return;
    this.flyTime += f.realDt;
    const span = Math.abs(this.flyTo - this.flyFrom);
    const done = rideFly.value < 0 && Math.abs(this.p - target) < 0.004;
    if (done || this.flyTime > 6 || span < 0.01) {
      this.flying = false;
      ctx.camera.release("mapFly", { blend: 1.2 });
      return;
    }
    const frac = clamp(Math.abs(this.p - this.flyFrom) / Math.max(span, 1e-4), 0, 1);
    const lift = Math.sin(Math.PI * frac) * clamp(span / 0.3, 0.45, 1);
    const pose = this.fly;
    const base = this.pose;
    const yaw = base.yaw;
    pose.position.set(base.position.x + Math.sin(yaw) * 140 * lift, base.position.y + 170 * lift, base.position.z + Math.cos(yaw) * 140 * lift);
    pose.yaw = yaw;
    pose.pitch = base.pitch - 30 * DEG * lift;
    pose.roll = 0;
    pose.fov = base.fov + 6 * lift;
    ctx.camera.request("mapFly", pose, PRIORITY.mapFly, { blend: 0.8, parallax: 0.2 });
  }

  /* ------------------------------------------------------------- particles */

  private updateParticles(f: Frame) {
    const dt = f.dt;
    const spray = this.spray;
    if (dt <= 0 || !this.worm || !spray) return;
    const ctx = this.ctx;
    const t = f.time;
    const sp = this.speed01;
    const k = this.particleScale;
    const R = WORM.R;
    const route = this.route;
    const p = samplePoint(route, this.s + CAM_BACK, this.pt);
    const fwdX = p.tx;
    const fwdZ = p.tz;
    const rx = -fwdZ;
    const rz = fwdX;
    const v = Math.max(this.speed, 0);
    const under = 1 - sstep(0.2, 0.6, this.endT);
    const ground = ctx.ground.height;
    const hx = this.head.x;
    const hy = this.head.y;
    const hz = this.head.z;

    // Bow wave: sand thrown up and out in a V where the head ploughs in, faster the faster it swims.
    const nBow = perFrame((260 + 2400 * sp) * k * under, dt);
    for (let i = 0; i < nBow; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const a = (0.2 + Math.random() * 1.1) * side;
      const ca = Math.cos(a) * R * 0.95;
      const sa = Math.sin(a) * R * 0.95;
      const x = hx + fwdX * ca + rx * sa;
      const z = hz + fwdZ * ca + rz * sa;
      const y = Math.max(ground(x, z), hy - R * 0.55) + 0.4;
      const out = 3 + Math.random() * (7 + 15 * sp);
      const up = 4 + Math.random() * (7 + 17 * sp);
      const carry = v * (0.3 + Math.random() * 0.4);
      const dirX = rx * side * 0.85 + fwdX * 0.3;
      const dirZ = rz * side * 0.85 + fwdZ * 0.3;
      const tt = t - Math.random() * dt;
      if (Math.random() < 0.82) {
        spray.emit(tt, x, y, z, dirX * out + fwdX * carry, up, dirZ * out + fwdZ * carry, 1.1 + Math.random() * 1.1, 0.28 + Math.random() * 0.5, GRAIN, 0.45, 0.95);
      } else {
        spray.emit(tt, x, y, z, dirX * out * 0.5 + fwdX * carry, up * 0.5, dirZ * out * 0.5 + fwdZ * carry, 1.4 + Math.random() * 1.2, 1.6 + Math.random() * 2.4, VEIL, 0.9, 0.3);
      }
    }

    // Sand streaming off the back and pouring down the flanks.
    const worm = this.worm;
    const segs = worm.segs;
    const stride = segs + 1;
    const nBack = perFrame((320 + 900 * sp) * k * under, dt);
    for (let i = 0; i < nBack; i++) {
      const ring = 4 + Math.floor(Math.pow(Math.random(), 1.3) * (worm.rings - 8));
      // Around the upper flanks (j = 0 is straight up in the ring frame).
      const j = (Math.floor((Math.random() - 0.5) * 0.55 * segs) + segs) % segs;
      const o = (ring * stride + j) * 3;
      const px = worm.pos[o];
      const py = worm.pos[o + 1];
      const pz = worm.pos[o + 2];
      if (py < ground(px, pz) + 0.3) continue;
      const nx = worm.nrm[o];
      const ny = worm.nrm[o + 1];
      const nz = worm.nrm[o + 2];
      const veil = Math.random() < 0.22;
      const push = 0.6 + Math.random() * 2.2;
      spray.emit(
        t - Math.random() * dt,
        px + nx * 0.2,
        py + ny * 0.2,
        pz + nz * 0.2,
        nx * push + fwdX * v * 0.6,
        ny * push * 0.4 + Math.random() * 0.8,
        nz * push + fwdZ * v * 0.6,
        1.4 + Math.random() * 1.4,
        veil ? 1.2 + Math.random() * 1.6 : 0.22 + Math.random() * 0.36,
        veil ? VEIL : GRAIN,
        veil ? 0.7 : 0.3,
        veil ? 0.32 : 0.9,
      );
    }

    // Dust boiling up along the waterline behind the head.
    const nDust = perFrame((16 + 60 * sp) * k * under, dt);
    for (let i = 0; i < nDust; i++) {
      const back = Math.random() * 70;
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = R * (1.05 + Math.random() * 0.5);
      const x = hx - fwdX * back + rx * side * off;
      const z = hz - fwdZ * back + rz * side * off;
      spray.emit(t - Math.random() * dt, x, ground(x, z) + 1, z, rx * side * 3 + fwdX * v * 0.25, 1.5 + Math.random() * 3, rz * side * 3 + fwdZ * v * 0.25, 2.5 + Math.random() * 2, 3.5 + Math.random() * 4.5, VEIL, 0.8, 0.18);
    }

    // Grit rushing past the rider at speed.
    const nGrit = perFrame(500 * sp * sp * k, dt);
    if (nGrit > 0) {
      const cam = ctx.camera.pose.position;
      const cy = ctx.camera.pose.yaw;
      const cfx = -Math.sin(cy);
      const cfz = -Math.cos(cy);
      for (let i = 0; i < nGrit; i++) {
        const d = 12 + Math.random() * 60;
        const lat = (Math.random() - 0.5) * 46;
        const x = cam.x + cfx * d - cfz * lat;
        const z = cam.z + cfz * d + cfx * lat;
        const y = cam.y + (Math.random() - 0.65) * 14;
        spray.emit(t, x, y, z, -cfx * v * 0.2, -1 - Math.random() * 2, -cfz * v * 0.2, 0.8 + Math.random() * 0.5, 0.1 + Math.random() * 0.14, GRAIN, 0.2, 0.75);
      }
    }

    // At the end the worm dives: a last burst where it goes under.
    if (this.endT > 0.2 && this.endT < 0.6) {
      const nDive = perFrame(1100 * k, dt);
      for (let i = 0; i < nDive; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * R * 1.6;
        const x = hx + Math.cos(a) * r - fwdX * Math.random() * 40;
        const z = hz + Math.sin(a) * r - fwdZ * Math.random() * 40;
        const veil = Math.random() < 0.2;
        spray.emit(t - Math.random() * dt, x, ground(x, z) + 0.5, z, Math.cos(a) * 6, 8 + Math.random() * 16, Math.sin(a) * 6, 2 + Math.random() * 2, veil ? 4 + Math.random() * 6 : 0.35 + Math.random() * 0.55, veil ? VEIL : GRAIN, veil ? 0.8 : 0.4, veil ? 0.45 : 0.95);
      }
    }
  }

  /** The wake: a trench with berms either side, pressed into the sand as the head ploughs on. */
  private updateWake() {
    const sh = this.s + CAM_BACK;
    if (sh < this.wakeS) {
      this.wakeS = sh;
      return;
    }
    if (this.endT > 0.6) return;
    const g = this.ctx.ground;
    const R = WORM.R;
    let n = 0;
    while (sh - this.wakeS > 6 && n < 4) {
      this.wakeS += 6;
      n++;
      const p = samplePoint(this.route, this.wakeS - R * 0.4, this.pt2);
      const angle = Math.atan2(p.tz, p.tx);
      g.stamp("dig", p.x, p.z, R * 0.8, 0.8, angle);
      this.wake = (this.wake + 1) % 2;
      const side = this.wake === 0 ? 1 : -1;
      g.stamp("ridge", p.x - p.tz * side * R * 1.3, p.z + p.tx * side * R * 1.3, R * 0.7, 1.6, angle);
    }
    if (sh - this.wakeS > 60) this.wakeS = sh;
  }

  /* --------------------------------------------------------- hover, click */

  private pickStone(ndcX: number, ndcY: number) {
    this.ndc.set(ndcX, ndcY);
    this.ray.setFromCamera(this.ndc, this.ctx.camera.camera);
    let best = -1;
    let bestT = Infinity;
    for (let i = 0; i < this.stones.length; i++) {
      const t = this.stones[i].raycast(this.ray.ray.origin, this.ray.ray.direction);
      if (t < bestT && t < 1200) {
        bestT = t;
        best = i;
      }
    }
    return best;
  }

  private updateHover(f: Frame) {
    const input = f.input;
    let h = this.hovered;
    if (input.moved || this.speed01 > 0.01) {
      h = input.overCanvas && input.inside && !input.touch ? this.pickStone(input.ndc.x, input.ndc.y) : -1;
    }
    this.setHovered(h);
    for (let i = 0; i < this.stones.length; i++) this.stones[i].setHover(i === this.hovered ? 1 : 0, f.realDt);
  }

  private setHovered(i: number) {
    if (i === this.hovered) return;
    this.hovered = i;
    const canvas = this.ctx.canvas;
    if (i >= 0) {
      canvas.style.cursor = "pointer";
      this.cursorSet = true;
    } else if (this.cursorSet) {
      canvas.style.removeProperty("cursor");
      this.cursorSet = false;
    }
    rideHover.set(i >= 0 ? this.stoneStop[i] : -1);
  }

  private onClick = (c: ClickInfo) => {
    if (!this.active || !c.onCanvas || c.dragged || c.button !== 0) return;
    const i = this.pickStone(c.ndcX, c.ndcY);
    if (i < 0) return;
    const href = this.stones[i].project.href;
    try {
      window.location.assign(href);
    } catch {
      /* navigation blocked (sandbox): the panel's link still works */
    }
  };

  dispose() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (this.active) {
      ctx.camera.release("ride", { cut: true });
      ctx.camera.release("mapFly", { cut: true });
      ctx.camera.setShakeFloor(this.name, 0);
      ctx.api.get("terrain")?.setCenter(-10, -150);
    }
    this.active = false;
    this.setHovered(-1);
    for (const m of this.stones) m.dispose();
    this.stones = [];
    this.worm?.dispose();
    this.worm = null;
    this.spray?.dispose();
    this.spray = null;
    this.primers?.dispose();
    this.primers = null;
    this.blank?.dispose();
    this.blank = null;
    rideHover.set(-1);
  }
}

/** The spray pool's size for a tier. */
function sprayCapacity(q: QualityBudget) {
  return [1800, 3600, 8000, 11000][q.level] ?? 8000;
}

/** Particles this frame for a rate per second, with the remainder rounded at random. */
function perFrame(rate: number, dt: number) {
  const n = rate * dt;
  return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
}
