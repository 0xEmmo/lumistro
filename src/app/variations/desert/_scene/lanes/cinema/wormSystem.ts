import * as THREE from "three";
import type { EruptSource, WormPhase } from "../../bus";
import { byTier } from "../../core/quality";
import { clamp, DEG, lerp, perFrame, rand, smoothstep } from "../../common";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { provideWorm, type EruptOptions, type WormApi } from "./api";
import { DetailedWorm } from "./detailedWorm";
import { breachPath, type WormPath } from "./path";

/*
 * The worm and its attack sequence (L1, #4): idle → thumping (2.3 s) → sign (a ridge runs in for 3.9 s) → erupting
 * (heave, breach, arc, dive) → settling (2.6 s) → idle. Also breaches on demand: eruptAt() for the finale, and on the
 * huntCaught event from the hunt system. Writes the analytic sand features (ctx.ground.features: sign ridge, mound,
 * holes), shake and a camera lean, and emits wormSignStart, wormSignNear, erupt, dive and wormGone. The sand off the
 * body, the breach debris and the shockwave belong to the curtain system, which listens to erupt and dive.
 */

const UP = new THREE.Vector3(0, 1, 0);

export class WormSystem implements System, WormApi {
  readonly name = "worm";
  phase: WormPhase = "idle";
  phaseTime = 0;
  emerged = false;
  finale = false;
  source: EruptSource = "other";
  readonly breach = new THREE.Vector3();
  readonly dive = new THREE.Vector3();
  worm!: DetailedWorm;
  run: WormPath | null = null;

  private ctx!: Ctx;
  private q!: QualityBudget;
  private right = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private arch = new THREE.Vector3();
  private signStart = new THREE.Vector3();
  private signDir = new THREE.Vector2();
  private signPerp = new THREE.Vector2();
  private signAmp = 0;
  private signNear = false;
  private dived = false;
  private moundH = 0;
  private hole1 = 0;
  private hole1Target = 0;
  private hole2 = 0;
  private hole2Target = 0;
  /** The worm wrote the holes since they last closed (so it zeroes them once, then lets go). */
  private holesOwned = false;
  private focus = 0;
  private focusTarget = new THREE.Vector3();
  private unsubs: (() => void)[] = [];

  get busy() {
    return this.phase !== "idle";
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.worm = new DetailedWorm(ctx.atmosphere.uniforms, ctx.view.uPxScale, this.q.level);
    ctx.scene.add(this.worm.group);
    provideWorm(ctx, this);
    ctx.bus.phase.set("idle");
    this.unsubs.push(ctx.events.on("huntCaught", ({ x, z }) => this.eruptAt(x, z, { source: "hunt" })));
  }

  setQuality(q: QualityBudget) {
    this.q = q;
    this.worm.setDetail(q.level);
  }

  headPosition(out: THREE.Vector3) {
    if (!this.run) return false;
    out.copy(this.worm.headPos);
    return true;
  }

  signPosition(out: THREE.Vector3) {
    if (this.phase !== "sign") return false;
    const s = this.ctx.ground.features.uSign.value;
    out.set(s.x, this.ctx.ground.height(s.x, s.y), s.y);
    return true;
  }

  /* ----------------------------------------------------------- starting */

  private setPhase(p: WormPhase) {
    this.phase = p;
    this.phaseTime = 0;
    this.ctx.bus.phase.set(p);
  }

  private setFrame(yaw: number, mirror: boolean) {
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    if (mirror) this.right.multiplyScalar(-1);
  }

  private shotYaw() {
    return this.ctx.api.get("scrollPath")?.baseYaw ?? this.ctx.camera.pose.yaw;
  }

  plantAt(x: number, z: number) {
    if (this.phase !== "idle" || this.ctx.reduced) return false;
    const y = this.ctx.ground.height(x, z);
    this.breach.set(x, y, z);
    this.finale = false;
    this.source = "thumper";
    this.setFrame(this.shotYaw(), false);
    this.ctx.api.get("thumper")?.place(x, y, z);
    this.setPhase("thumping");
    return true;
  }

  eruptAt(x: number, z: number, opts: EruptOptions = {}) {
    if (this.phase !== "idle" || this.ctx.reduced) return false;
    this.breach.set(x, this.ctx.ground.height(x, z), z);
    this.source = opts.source ?? "other";
    this.setFrame(opts.yaw ?? this.shotYaw(), !!opts.mirror);
    this.beginEruption(!!opts.finale, opts);
    return true;
  }

  /** The ridge starts just past the right edge of the frame and runs in to the thumper, along whichever line keeps most of its run in sight. */
  private beginSign() {
    const camera = this.ctx.camera.camera;
    const ground = this.ctx.ground.height;
    const cam = camera.position;
    const P = this.breach;
    const halfH = Math.atan(Math.tan((camera.fov * DEG) / 2) * camera.aspect);
    const dP = Math.max(P.distanceTo(cam), 200);
    const cand = new THREE.Vector3();
    const probe = new THREE.Vector3();
    const ndc = new THREE.Vector3();
    let best = -1;
    for (const extra of [6, 12, 0, 18]) {
      for (const f of [1.05, 1.3, 0.85, 1.6]) {
        const ang = halfH + extra * DEG;
        cand.copy(cam).addScaledVector(this.fwd, Math.cos(ang) * dP * f).addScaledVector(this.right, Math.sin(ang) * dP * f);
        let seen = 0;
        for (let k = 1; k <= 10; k++) {
          probe.lerpVectors(cand, P, k / 11);
          probe.y = ground(probe.x, probe.z);
          if (!this.inView(probe, 3)) continue;
          ndc.copy(probe).project(camera);
          seen += Math.abs(ndc.x) < 0.95 ? 1 : 0.3;
        }
        if (seen > best + 0.5) {
          best = seen;
          this.signStart.copy(cand);
        }
      }
    }
    this.signDir.set(P.x - this.signStart.x, P.z - this.signStart.z).normalize();
    this.signPerp.set(-this.signDir.y, this.signDir.x);
    const feat = this.ctx.ground.features;
    feat.uSignDir.value.copy(this.signDir);
    feat.uSignFrom.value.set(this.signStart.x, this.signStart.z);
    this.signAmp = 0;
    this.signNear = false;
    this.setPhase("sign");
    this.ctx.events.emit("wormSignStart", { x: this.signStart.x, z: this.signStart.z, toX: P.x, toZ: P.z });
  }

  private beginEruption(finale: boolean, opts: EruptOptions = {}) {
    this.finale = finale;
    const ground = this.ctx.ground.height;
    const R = opts.radius ?? (finale ? 30 : 18);
    const P = this.breach;
    this.arch.copy(this.right).multiplyScalar(-0.82).addScaledVector(this.fwd, finale ? 0 : -0.57).normalize();
    const height = opts.height ?? 5.4;
    const span = opts.span ?? 9.5;
    const { path, dive } = breachPath(P, this.right, this.arch, R, finale ? 105 : 72, ground, { height, span, bodyLength: 19 });
    this.run = path;
    this.dive.copy(dive);
    this.worm.setFogScale(finale ? 0.32 : 0.55);
    this.worm.start(path, path.uEmerge - R * 3.6);
    this.emerged = false;
    this.dived = false;
    this.moundH = 0;
    this.focusTarget.copy(P).addScaledVector(UP, R * height * 0.55).addScaledVector(this.arch, R * span * 0.28);
    this.setPhase("erupting");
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

  /* -------------------------------------------------------------- frame */

  update(f: Frame) {
    const dt = f.dt;
    const ctx = this.ctx;
    const feat = ctx.ground.features;
    const time = f.time;
    this.phaseTime += dt;

    if (this.phase === "thumping" && this.phaseTime > 2.3) this.beginSign();

    if (this.phase === "sign") {
      const ground = ctx.ground.height;
      const sand = ctx.sand;
      const P = this.breach;
      const dur = 3.9;
      const p = Math.min(this.phaseTime / dur, 1);
      const e = Math.pow(p, 1.35);
      const x = lerp(this.signStart.x, P.x, e);
      const z = lerp(this.signStart.z, P.z, e);
      this.signAmp = lerp(this.signAmp, 4.5 + 3.5 * p, 1 - Math.exp(-dt * 3));
      feat.uSign.value.set(x, z, this.signAmp * smoothstep(0, 0.12, p), 0);
      ctx.audio.rumble(0.12 + 0.55 * p, 80 + 140 * p);
      ctx.camera.setShakeFloor("worm", 0.05 + 0.12 * p);
      if (!this.signNear && p >= 0.75) {
        this.signNear = true;
        ctx.events.emit("wormSignNear", { x, z });
      }
      const dir = this.signDir;
      const perp = this.signPerp;
      const lift = this.signAmp;
      const n = perFrame(byTier(this.q, [400, 900, 2400, 2400]), dt);
      for (let k = 0; k < n; k++) {
        const lat = rand(-16, 16);
        const back = rand(-6, 30);
        const px = x + perp.x * lat - dir.x * back;
        const pz = z + perp.y * lat - dir.y * back;
        const py = ground(px, pz) + lift * 0.8;
        const out = lat * 0.25;
        sand.emit(time - rand(0, dt), px, py, pz, dir.x * 9 + perp.x * out + rand(-2, 2), rand(5, 13), dir.y * 9 + perp.y * out + rand(-2, 2), rand(1.2, 2.4), rand(0.35, 0.8), 0, 0.6);
      }
      // A line of dust that hangs in the air behind the ridge.
      for (let k = perFrame(byTier(this.q, [30, 60, 110, 110]), dt); k > 0; k--) {
        const back = rand(0, 30);
        const px = x - dir.x * back + rand(-8, 8);
        const pz = z - dir.y * back + rand(-8, 8);
        const py = ground(px, pz) + lift * 0.6;
        const tall = Math.random() < 0.25;
        sand.emit(time - rand(0, dt), px, py, pz, dir.x * 2 + rand(-1, 1), tall ? rand(9, 16) : rand(3, 8), dir.y * 2 + rand(-1, 1), rand(5, 7.5), rand(8, 15), 1, 0.6, 0.9);
      }
      if (p >= 1) this.beginEruption(false);
    }

    if (this.phase === "erupting" && this.run) this.updateRun(f);

    if (this.phase === "settling") {
      ctx.camera.setShakeFloor("worm", 0);
      ctx.audio.rumble(0, 60);
      ctx.audio.hiss(0);
      if (this.phaseTime > 2.6) this.setPhase("idle");
    }

    // Ease the disturbed sand back to rest.
    this.hole1 += (this.hole1Target - this.hole1) * (1 - Math.exp(-dt * (this.hole1Target > this.hole1 ? 6 : 0.7)));
    this.hole2 += (this.hole2Target - this.hole2) * (1 - Math.exp(-dt * (this.hole2Target > this.hole2 ? 6 : 0.7)));
    // Leave the holes alone once they have closed: the swallow borrows uHole2 and uMound while the worm is idle.
    if (this.hole1 > 1e-4 || this.hole1Target > 0) feat.uHole.value.w = this.hole1;
    else if (feat.uHole.value.w > 0 && this.holesOwned) feat.uHole.value.w = 0;
    if (this.hole2 > 1e-4 || this.hole2Target > 0) feat.uHole2.value.w = this.hole2;
    else if (feat.uHole2.value.w > 0 && this.holesOwned) feat.uHole2.value.w = 0;
    if (this.hole1 <= 1e-4 && this.hole2 <= 1e-4 && this.hole1Target === 0 && this.hole2Target === 0) this.holesOwned = false;
    const sign = feat.uSign.value;
    if (this.phase !== "sign" && sign.z > 0) sign.z = Math.max(0, sign.z - dt * 3);

    // During a nearby breach the camera leans toward it.
    const want = this.phase === "erupting" && !this.finale && f.scroll.stage < 0.6 && !ctx.api.get("cinematics")?.live ? 1 : 0;
    this.focus += (want - this.focus) * (1 - Math.exp(-dt * (want ? 1.6 : 0.8)));
    const k = this.focus > 0.001 ? this.focus : 0;
    ctx.camera.look("worm", this.focusTarget, k * 0.45, k * 0.55);
  }

  private updateRun(f: Frame) {
    const ctx = this.ctx;
    const dt = f.dt;
    const run = this.run!;
    const worm = this.worm;
    const feat = ctx.ground.features;
    const R = run.radius;
    const far = this.finale;
    const P = this.breach;
    const Q = this.dive;
    worm.advance(dt);
    worm.openTarget = worm.breachOpen();
    worm.update(dt, f.time, ctx.ground.height);
    const u = worm.headU;
    const L = run.bodyLength;
    const prox = far ? 0 : clamp(1.35 - P.distanceTo(ctx.camera.camera.position) / 420, 0.2, 1);

    // The sand heaves before it breaks.
    if (!this.emerged) {
      const k = smoothstep(run.uEmerge - R * 3.6, run.uEmerge, u);
      this.moundH = R * 0.5 * k;
      feat.uMound.value.set(P.x, P.z, R * 1.7, this.moundH);
      ctx.camera.setShakeFloor("worm", far ? 0 : 0.15 + 0.35 * k * prox);
      ctx.audio.rumble(far ? 0.25 : 0.7 + 0.3 * k, 140 + 60 * k);
    } else if (this.moundH > 0) {
      this.moundH = Math.max(0, this.moundH - dt * R * 0.8);
      feat.uMound.value.w = this.moundH;
    }

    if (!this.emerged && u >= run.uEmerge - R * 0.4) {
      this.emerged = true;
      ctx.api.get("thumper")?.hide();
      feat.uHole.value.set(P.x, P.z, R * 1.15, this.hole1);
      this.hole1Target = 1;
      this.holesOwned = true;
      ctx.camera.shake(far ? 0 : 1.1 * prox);
      ctx.audio.roar(far ? 0.35 : 1);
      ctx.events.emit("erupt", { x: P.x, y: P.y, z: P.z, radius: R, finale: far, source: this.source });
    }

    if (this.emerged) {
      ctx.camera.setShakeFloor("worm", far ? 0 : 0.14 * prox);
      ctx.audio.hiss(far ? 0.15 : 0.6);
    }

    if (!this.dived && u >= run.uDive) {
      this.dived = true;
      feat.uHole2.value.set(Q.x, Q.z, R * 1.15, this.hole2);
      this.hole2Target = 1;
      this.holesOwned = true;
      ctx.camera.shake(far ? 0 : 0.55 * prox);
      ctx.audio.roar(far ? 0.2 : 0.55);
      ctx.events.emit("dive", { x: Q.x, y: Q.y, z: Q.z, finale: far });
    }

    if (u - L >= run.uEmerge && this.hole1Target > 0) this.hole1Target = 0;
    if (u - L >= run.uDive + R * 0.6) {
      this.hole2Target = 0;
      worm.stop();
      this.run = null;
      ctx.atmosphere.spiceBoost = 1;
      ctx.audio.rumble(0, 60);
      this.setPhase("settling");
      ctx.events.emit("wormGone", { finale: far });
    }
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (!this.worm) return;
    this.ctx.scene.remove(this.worm.group);
    this.worm.dispose();
    this.ctx.camera.dropOwner("worm");
    this.ctx.audio.rumble(0, 60);
    this.ctx.audio.hiss(0);
    this.ctx.bus.phase.set("idle");
  }
}
