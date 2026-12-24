import * as THREE from "three";
import { clock } from "../../core/input";
import type { Ctx, Frame, QualityBudget, ScrollState, System } from "../../core/types";
import { ridgeRadius } from "./config";
import { attachGroundDebug, groundDebugOn } from "./debug";
import { kickSign } from "./grains";
import { pressRidge } from "./prints";
import { WormSign, type SignHost, type SignTarget } from "./pursuit";
import { RhythmDetector } from "./rhythm";
import { huntPhase, type HuntPhase } from "./state";

/*
 * #3 The hunt (L2). A steady rhythm on the sand (an even walking pace from moving the pointer, or even clicks) brings
 * worm sign that chases the pointer. When the pointer stops, the sign stops and listens; still for 0.8 s, or a broken
 * rhythm, loses it: it slows, wanders and sinks (huntLost). Reaching the pointer emits huntCaught {x, z}, and the worm
 * system breaches there. Only in the hero, never during an attack or the swallow, with a cooldown between hunts.
 */

export interface HuntApi {
  readonly phase: HuntPhase;
  /** Worm sign is running toward the pointer. */
  readonly active: boolean;
  /** 0..1, how close the sign is to the pointer (for the score and captions). */
  readonly closeness: number;
  /** The sign's head on the sand. False when no sign is running. */
  signPosition(out: THREE.Vector3): boolean;
  /** Start a hunt toward the pointer now, if allowed (debugging and tests). */
  start(): boolean;
}

declare module "../../core/types" {
  interface SystemApis {
    hunt: HuntApi;
  }
}

/** The walking pace (footprints' beats): intervals that count as a pace, and how steady they must be. */
const STEP_START = { n: 7, cv: 0.2, min: 0.05, max: 1.2 };
/** A fast pace must also be held this long (more beats) before it counts. */
const START_SPAN_S = 1.6;
const CLICK_START = { n: 6, cv: 0.18, min: 0.15, max: 1.5 };
/** Losing it: an interval this far (a fraction) from the recent median is off the beat; still for this long is gone. */
const BROKEN_TOL = 0.55;
const STILL_S = 0.8;
/** It stops to listen once the pointer has been still this long (and no clicks are drumming). */
const PAUSE_S = 0.25;
/** Off the beat for this long before it gives up. */
const GRACE_S = 0.45;
const COOLDOWN_LOST = 5;
const COOLDOWN_CAUGHT = 6;

export class HuntSystem implements System, HuntApi {
  readonly name = "hunt";
  phase: HuntPhase = "idle";
  private ctx!: Ctx;
  private q!: QualityBudget;
  private sign = new WormSign();
  private steps = new RhythmDetector(16);
  private clicks = new RhythmDetector(16);
  private offStep: (() => void) | null = null;
  private target: SignTarget = { x: 0, z: 0, vx: 0, vz: 0 };
  private targetOk = false;
  private targetAt = -Infinity;
  private hadTarget = false;
  private cooldownUntil = 0;
  private brokenFor = 0;
  /** "listening" holds this long after the pace last looked steady, so the hint doesn't flicker. */
  private listenUntil = 0;
  private caughtAt = 0;
  private wormSeenBusy = false;
  private host: SignHost;
  private v = new THREE.Vector3();
  private cand = new THREE.Vector3();
  private detachDebug: (() => void) | null = null;

  constructor() {
    this.host = {
      stamp: (x, z, angle, radius, strength) => {
        pressRidge(this.ctx.ground, x, z, angle, radius, strength);
      },
      // The wind fill keeps exp(-dt * fillRate / 30) of a stamp's height per frame (core/ground.ts).
      keep: (age) => Math.exp((-age * Math.max(0, this.ctx.ground.fillRate)) / 30),
    };
  }

  /** Numbers for debugging overlays. */
  stats() {
    return {
      stepsCv: this.steps.cv(STEP_START.n),
      stepsMean: this.steps.mean(STEP_START.n),
      clicksCv: this.clicks.cv(CLICK_START.n),
      signDist: this.sign.mode === "off" ? -1 : this.sign.dist,
      signSpeed: this.sign.speed,
      cooldown: Math.max(0, this.cooldownUntil - clock()),
    };
  }

  get active() {
    return this.phase === "hunting" || this.phase === "near";
  }

  get closeness() {
    return this.sign.mode === "off" ? 0 : this.sign.closeness;
  }

  signPosition(out: THREE.Vector3) {
    if (this.sign.mode === "off") return false;
    out.set(this.sign.x, this.ctx.ground.height(this.sign.x, this.sign.z), this.sign.z);
    return true;
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    ctx.api.provide("hunt", this);
    this.subscribeSteps();
    if (groundDebugOn()) this.detachDebug = attachGroundDebug(ctx, () => ({ phase: this.phase, closeness: this.closeness, ...this.stats() }), () => this.start());
  }

  setQuality(q: QualityBudget) {
    // A new field size means a fresh, flat height field: the bulge already pressed is gone with the old one.
    if (q.groundFieldRes !== this.q.groundFieldRes || q.groundFieldSize !== this.q.groundFieldSize) this.sign.forget();
    this.q = q;
  }

  private subscribeSteps() {
    if (this.offStep) return;
    const fp = this.ctx.api.get("footprints");
    if (fp) this.offStep = fp.onBeat((t) => this.steps.push(t));
  }

  private setPhase(p: HuntPhase) {
    if (this.phase === p) return;
    this.phase = p;
    huntPhase.set(p);
  }

  /** Allowed to hunt right now: the hero, no attack, no swallow, not digging. */
  private allowed(scroll: ScrollState) {
    const ctx = this.ctx;
    if (ctx.reduced) return false;
    if (ctx.api.get("worm")?.busy) return false;
    if (scroll.section !== "hero" || scroll.sections.swallow.pinned > 0.001) return false;
    return true;
  }

  start() {
    if (this.sign.mode !== "off" || !this.allowed(this.ctx.scroll) || !this.targetOk) return false;
    return this.begin();
  }

  update(f: Frame) {
    const ctx = this.ctx;
    if (ctx.reduced) return;
    this.subscribeSteps();
    const now = clock();
    const input = f.input;

    for (const c of input.clicks) if (c.onCanvas && !c.dragged && c.button === 0) this.clicks.push(c.time);
    this.updateTarget(f, now);

    const allowed = this.allowed(f.scroll);
    const digging = !!ctx.api.get("footprints")?.digging;

    switch (this.phase) {
      case "idle":
      case "listening": {
        if (!allowed || now < this.cooldownUntil || digging) {
          this.listenUntil = 0;
          this.setPhase("idle");
          break;
        }
        const moving = now - input.lastMoveTime < 0.4;
        const stepsSteady = moving && this.steps.steady(this.paceWindow(), STEP_START.cv, STEP_START.min, STEP_START.max) && now - this.steps.last < 1.5 * this.steps.mean(4) + 0.25;
        const clicksSteady = this.clicks.steady(CLICK_START.n, CLICK_START.cv, CLICK_START.min, CLICK_START.max) && now - this.clicks.last < 1.5 * this.clicks.mean(4) + 0.25;
        if ((stepsSteady || clicksSteady) && this.targetOk && this.begin()) break;
        const clicking = now - this.clicks.last < 1.5;
        const building = (moving && this.steps.steady(4, 0.26, STEP_START.min, STEP_START.max)) || (clicking && this.clicks.steady(3, 0.26, CLICK_START.min, CLICK_START.max));
        if (building) this.listenUntil = now + 1.5;
        this.setPhase(building || now < this.listenUntil ? "listening" : "idle");
        break;
      }
      case "hunting":
      case "near": {
        if (!allowed) {
          this.lose();
          break;
        }
        this.brokenFor = this.rhythmAlive(now, input.lastMoveTime) ? 0 : this.brokenFor + f.realDt;
        if (this.brokenFor > GRACE_S) {
          this.lose();
          break;
        }
        const cl = this.clicks;
        const hearing = now - input.lastMoveTime < PAUSE_S || now - cl.last < Math.max(0.6, 1.6 * (cl.median(4) || 0));
        const caught = this.sign.update(f.dt, this.targetOk && hearing ? this.target : null, this.host);
        if (caught) {
          this.catch();
          break;
        }
        if (!ctx.ground.contains(this.sign.x, this.sign.z)) {
          this.lose();
          break;
        }
        this.setPhase(this.sign.closeness > 0.75 ? "near" : "hunting");
        break;
      }
      case "lost": {
        this.sign.update(f.dt, null, this.host);
        if (this.sign.mode === "off") this.setPhase("idle");
        break;
      }
      case "caught": {
        const busy = !!ctx.api.get("worm")?.busy;
        if (busy) this.wormSeenBusy = true;
        const t = now - this.caughtAt;
        if ((this.wormSeenBusy && !busy) || (!this.wormSeenBusy && t > 2.5) || t > 40) {
          this.cooldownUntil = now + COOLDOWN_CAUGHT;
          this.steps.clear();
          this.clicks.clear();
          this.setPhase("idle");
        }
        break;
      }
    }

    const s = this.sign;
    if (s.mode !== "off" && s.amp > 0.01) {
      const cam = ctx.camera.camera.position;
      // Two or three pixels a grain at any distance.
      const grain = Math.min(Math.max(Math.hypot(s.x - cam.x, s.z - cam.z) * 0.0028, 0.07), 0.7);
      kickSign(ctx.sand, f.time, f.dt, s.x, ctx.ground.height(s.x, s.z), s.z, s.heading, s.speed, s.R, s.amp, this.q.particleScale, ctx.ground.height, grain);
    }
    // The ground trembles as it closes in, more when that is near the camera.
    let shake = 0;
    if (this.active) {
      const cam = ctx.camera.camera.position;
      const near = 1 - Math.min(Math.hypot(s.x - cam.x, s.z - cam.z) / 260, 1);
      shake = s.closeness * s.closeness * (0.05 + 0.2 * near);
    }
    ctx.camera.setShakeFloor("hunt", shake);
  }

  /** The pointer's ground point while it is over open sand inside the height field, with a smoothed velocity. */
  private updateTarget(f: Frame, now: number) {
    const input = f.input;
    const ground = this.ctx.ground;
    let ok = false;
    if (input.inside && input.overCanvas && input.worldValid) {
      const w = input.world;
      if (ground.contains(w.x, w.z)) {
        ok = true;
        const t = this.target;
        if (this.hadTarget && f.realDt > 0) {
          // Drift, not the instant speed: averaged over about a second.
          const k = 1 - Math.exp(-f.realDt * 0.9);
          const vx = (w.x - t.x) / f.realDt;
          const vz = (w.z - t.z) / f.realDt;
          // A jump (pointer re-entering) is not a velocity.
          if (Math.hypot(vx, vz) < 900) {
            t.vx += (vx - t.vx) * k;
            t.vz += (vz - t.vz) * k;
          }
        } else {
          t.vx = t.vz = 0;
        }
        t.x = w.x;
        t.z = w.z;
        this.targetAt = now;
      }
    }
    if (!ok && now - this.targetAt > 0.1) {
      this.target.vx *= 0.9;
      this.target.vz *= 0.9;
    }
    this.hadTarget = ok;
    // Keep chasing the last point for a moment after the pointer leaves the sand.
    this.targetOk = ok || now - this.targetAt < STILL_S;
  }

  /** Intervals the pace is judged over: at least STEP_START.n, and enough to span START_SPAN_S (up to 15). */
  private paceWindow() {
    const m = this.steps.mean(STEP_START.n);
    if (!(m > 0)) return STEP_START.n;
    return Math.min(15, Math.max(STEP_START.n, Math.ceil(START_SPAN_S / m)));
  }

  /**
   * Is the rhythm still being kept, by the footsteps or the clicks? Judged on the median of the last six intervals:
   * a beat is due within ~2.5 medians, and at most two of the six may stray far from it (a stumble is forgiven).
   */
  private rhythmAlive(now: number, lastMove: number) {
    const st = this.steps;
    const ms = st.median(6);
    const stepsAlive = now - lastMove < STILL_S && now - st.last < Math.max(STILL_S, 2.5 * (ms || 0)) && st.outliers(6, BROKEN_TOL) <= 2;
    const cl = this.clicks;
    const mc = cl.median(6);
    const clicksAlive = now - cl.last < Math.max(STILL_S, 2.5 * (mc || 0)) && cl.outliers(6, BROKEN_TOL) <= 2;
    return stepsAlive || clicksAlive;
  }

  /** Worm sign rises somewhere in view, a fair distance from the pointer, and turns toward it. */
  private begin() {
    const ctx = this.ctx;
    const camera = ctx.camera.camera;
    const cam = camera.position;
    const T = this.target;
    const dT = Math.hypot(T.x - cam.x, T.z - cam.z);
    const R = ridgeRadius(dT, ctx.ground.texel);
    // Far enough out for a chase of a few seconds.
    const D = Math.min(Math.max(dT * 1.1 + 55, R * 14), R * 22);
    const ground = ctx.ground.height;
    let best = -Infinity;
    let bx = 0;
    let bz = 0;
    const tv = this.v.set(T.x, ground(T.x, T.z), T.z).project(camera);
    const tNdcX = tv.x;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = T.x + Math.cos(a) * D;
      const z = T.z + Math.sin(a) * D;
      const m = R * 2.5;
      if (!ctx.ground.contains(x - m, z - m) || !ctx.ground.contains(x + m, z + m)) continue;
      const dc = Math.hypot(x - cam.x, z - cam.z);
      if (dc < 30) continue;
      const p = this.cand.set(x, ground(x, z), z);
      const v = this.v.copy(p).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 0.92 || v.y < -0.95) continue;
      let score = 0;
      // Coming from beyond the pointer reads best; from the side is next.
      score += Math.min((dc - dT) / D, 1) * 1.2;
      score += Math.min(Math.abs(v.x - tNdcX), 0.8) * 1.5;
      if (this.inView(p, 2)) score += 2;
      score += Math.random() * 0.3;
      if (score > best) {
        best = score;
        bx = x;
        bz = z;
      }
    }
    if (best === -Infinity) return false;
    // Not straight at you: a curve shows off the turn.
    const heading = Math.atan2(T.z - bz, T.x - bx) + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4);
    this.sign.start(bx, bz, heading, R);
    this.brokenFor = 0;
    this.setPhase("hunting");
    ctx.events.emit("huntStart", { x: bx, z: bz });
    return true;
  }

  private lose() {
    const s = this.sign;
    s.sink();
    this.cooldownUntil = clock() + COOLDOWN_LOST;
    this.steps.clear();
    this.clicks.clear();
    this.setPhase("lost");
    this.ctx.events.emit("huntLost", { x: s.x, z: s.z });
  }

  private catch() {
    const T = this.target;
    this.sign.stop(this.host);
    this.caughtAt = clock();
    this.wormSeenBusy = false;
    this.setPhase("caught");
    this.ctx.camera.setShakeFloor("hunt", 0);
    this.ctx.camera.shake(0.5);
    this.ctx.events.emit("huntCaught", { x: T.x, z: T.z });
  }

  /** Whether a point `lift` units above p is visible from the camera over the dunes. */
  private inView(p: THREE.Vector3, lift: number) {
    const cam = this.ctx.camera.camera.position;
    const ground = this.ctx.ground.height;
    for (let k = 1; k < 32; k++) {
      const t = k / 32;
      const x = cam.x + (p.x - cam.x) * t;
      const z = cam.z + (p.z - cam.z) * t;
      const y = cam.y + (p.y + lift - cam.y) * t;
      if (y < ground(x, z) + 0.3) return false;
    }
    return true;
  }

  dispose() {
    this.detachDebug?.();
    this.detachDebug = null;
    this.offStep?.();
    this.offStep = null;
    if (!this.ctx) return;
    if (this.sign.mode !== "off") this.sign.stop(this.host);
    this.ctx.camera.setShakeFloor("hunt", 0);
    huntPhase.set("idle");
  }
}
