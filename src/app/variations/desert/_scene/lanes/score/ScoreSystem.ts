import * as THREE from "three";
import type { SceneEvents } from "../../bus";
import type { Ctx, Frame, QualityBudget, ScrollState, SectionName, System } from "../../core/types";
import type { Spatial } from "./engine";
import { Score, type ScoreDebug } from "./score";

/*
 * #15 The score in the scene (L6). Owns the Score and feeds it:
 *   - every scene event (ctx.events.onAny), placed left/right and near/far from the camera when it has x/z;
 *   - the channels: bus.sound (the switch), bus.timeOfDay (the moods turn with the light), bus.trance (spice vision),
 *     bus.storm;
 *   - each frame: the scroll zone and its progress, the ride's speed, where the worm or the hunt's sign is moving.
 * The legacy SFX (ctx.audio.thump / rumble / hiss / roar, called by the thumper, the worm and the swallow) play
 * through the same score: DesertAudio is a facade over it.
 *
 * Sound starts off, on every visit and under reduced motion. The first trusted gesture (ctx.input.onGesture) warms
 * the audio device up off the main thread; the AudioContext is created from the gesture that turns sound on (the
 * switch's click sets bus.sound inside it), never on the "Call the worm" click, and the rest is built in small steps
 * after it, so neither click costs a frame. The quality tier caps the voices.
 *
 * ?debug=score (or debug=a,score, or a second debug param) exposes window.__desertScore: debug() (state, voices,
 * mood, build steps), meter() (output RMS / peak in dBFS, from an analyser made on the first call) and events.
 */

declare global {
  interface Window {
    __desertScore?: {
      debug(): ScoreDebug;
      meter(): { rms: number; peak: number } | null;
      /** The last 60 events the score heard: [ms since load, type]. */
      events: [number, string][];
    };
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** The measure of each zone the score follows: the sticky zones scrub with `pinned`, the storms with `through`. */
function zoneProgress(s: ScrollState, name: SectionName) {
  const z = s.sections[name];
  switch (name) {
    case "swallow":
    case "work":
      return z.pinned;
    case "stormA":
    case "stormB":
      return z.through;
    default:
      return z.progress;
  }
}

type Activation = { userActivation?: { isActive: boolean } };

export class ScoreSystem implements System {
  readonly name = "score";
  private ctx!: Ctx;
  private score: Score | null = null;
  private unsubs: (() => void)[] = [];
  /** Inside a trusted gesture's dispatch (set by ctx.input.onGesture, cleared after the task). */
  private inGesture = false;
  private gestureTimer = 0;
  /** Reduced motion has no loop: the score keeps its own time while sound is on. */
  private ticker = 0;
  private debugging = false;
  private readonly where: Spatial = { pan: 0, dist: 0 };
  private readonly tmp = new THREE.Vector3();

  init(ctx: Ctx) {
    this.ctx = ctx;
    const q = ctx.quality.budget;
    const score = new Score({ reduced: false, enabled: false, voices: q.audioVoices, level: q.level });
    this.score = score;
    score.attach(window, false);
    ctx.audio.attach(score);
    // Sound starts off: only the sound switches turn it on.
    ctx.audio.setEnabled(false);
    ctx.bus.sound.set(false);
    score.setTimeOfDay(ctx.bus.timeOfDay.value);
    score.setTrance(ctx.bus.trance.value);
    score.setStorm(ctx.bus.storm.value);
    this.unsubs.push(
      ctx.input.onGesture(this.onGesture),
      ctx.events.onAny(this.onEvent),
      ctx.bus.sound.subscribe(this.onSound),
      ctx.bus.timeOfDay.subscribe(this.onTimeOfDay),
      ctx.bus.trance.subscribe(this.onTrance),
      ctx.bus.storm.subscribe(this.onStorm),
    );
    try {
      const params = new URLSearchParams(window.location.search).getAll("debug");
      this.debugging = params.some((v) => v.split(",").includes("score"));
    } catch {
      this.debugging = false;
    }
    if (this.debugging) window.__desertScore = { debug: () => score.debug(), meter: () => score.meter(), events: [] };
  }

  /* ------------------------------------------------------------- gestures */

  private onGesture = () => {
    this.inGesture = true;
    if (!this.gestureTimer) this.gestureTimer = window.setTimeout(this.endGesture, 0);
    const s = this.score;
    if (!s) return;
    // The first gesture warms the audio device up (off the main thread), so turning sound on later costs no frame.
    s.warm();
    // Sound already on: create the context, or resume one the browser suspended.
    if (this.ctx.bus.sound.value) s.unlock();
  };

  private endGesture = () => {
    this.gestureTimer = 0;
    this.inGesture = false;
  };

  private gestureNow() {
    return this.inGesture || !!(navigator as Navigator & Activation).userActivation?.isActive;
  }

  /* ------------------------------------------------------------- channels */

  private onSound = (on: boolean) => {
    const s = this.score;
    if (!s) return;
    s.setEnabled(on);
    // The switch's click is the gesture: unlock inside it (outside one, the next gesture does).
    if (on && this.gestureNow()) s.unlock();
    this.syncTicker();
  };

  private onTimeOfDay = (t: number) => this.score?.setTimeOfDay(t);
  private onTrance = (x: number) => this.score?.setTrance(x);
  private onStorm = (x: number) => this.score?.setStorm(x);

  /* --------------------------------------------------------------- events */

  private onEvent = <K extends keyof SceneEvents>(type: K, payload: SceneEvents[K]) => {
    const s = this.score;
    if (!s) return;
    const p = payload as { x?: unknown; z?: unknown } | undefined;
    const where = p && typeof p.x === "number" && typeof p.z === "number" ? this.place(p.x, p.z) : undefined;
    s.on(type, payload, where);
    const log = this.debugging ? window.__desertScore?.events : undefined;
    if (log) {
      log.push([Math.round(performance.now()), String(type)]);
      if (log.length > 60) log.shift();
    }
  };

  /** Pan (the camera's right) and distance (0 near .. 1 far) of a ground point. Reuses one object. */
  private place(x: number, z: number): Spatial {
    const pose = this.ctx.camera.pose;
    const dx = x - pose.position.x;
    const dz = z - pose.position.z;
    const d = Math.hypot(dx, dz);
    // right(yaw) = (cos yaw, 0, -sin yaw)
    const side = d > 1e-3 ? (dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw)) / d : 0;
    this.where.pan = 0.8 * side;
    this.where.dist = clamp01((d - 150) / 1400);
    return this.where;
  }

  /* ---------------------------------------------------------------- frame */

  update(f: Frame) {
    if (this.ctx.reduced) return;
    this.drive(f.scroll);
  }

  private tick = () => this.drive(this.ctx.scroll);

  private drive(s: ScrollState) {
    const score = this.score;
    if (!score || !score.live) return;
    const zone = s.section;
    score.setSection(zone, zoneProgress(s, zone));
    const api = this.ctx.api;
    const ride = api.get("ride");
    score.setRideSpeed(ride && ride.active ? ride.speed01 : 0);
    // Something moving under the sand: the hunt's sign (its closeness drives the rumble), or the attack's sign
    // and head (the worm system drives that rumble's level; the score places it).
    const hunt = api.get("hunt");
    const worm = api.get("worm");
    const t = this.tmp;
    if (hunt && hunt.active && hunt.signPosition(t)) score.setThreat(hunt.closeness, this.place(t.x, t.z).pan);
    else if (worm && worm.phase === "sign" && worm.signPosition(t)) score.setThreat(0, this.place(t.x, t.z).pan);
    else if (worm && worm.phase === "erupting" && worm.headPosition(t)) score.setThreat(0, this.place(t.x, t.z).pan);
    else score.setThreat(0);
    score.update();
  }

  private syncTicker() {
    const want = this.ctx.reduced && !!this.score && this.ctx.bus.sound.value;
    if (want && !this.ticker) this.ticker = window.setInterval(this.tick, 50);
    else if (!want && this.ticker) {
      window.clearInterval(this.ticker);
      this.ticker = 0;
    }
  }

  setQuality(q: QualityBudget) {
    this.score?.setQuality(q.audioVoices, q.level);
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    if (this.gestureTimer) window.clearTimeout(this.gestureTimer);
    this.gestureTimer = 0;
    if (this.ticker) window.clearInterval(this.ticker);
    this.ticker = 0;
    this.ctx?.audio.attach(null);
    this.score?.dispose();
    this.score = null;
    if (this.debugging) delete window.__desertScore;
  }
}
