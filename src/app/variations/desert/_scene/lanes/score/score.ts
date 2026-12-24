import type { SceneEvents } from "../../bus";
import type { SectionName } from "../../core/types";
import { Hum, Ride, Rumble, Storm, Texture, TrancePad, Wind } from "./ambience";
import { Drone, Pulse, Shimmer, bell } from "./bed";
import * as cue from "./cues";
import { clamp, clamp01, degree, elerp, lerp, pick, poisson, rnd, runSteps } from "./dsp";
import { AudioEngine, P, buildEngine, voicePlan, type Level, type Spatial } from "./engine";
import {
  ATTACK,
  MOODS,
  MOOD_NAMES,
  PHRASES,
  moodWeights,
  neutralSwallow,
  stormCurve,
  swallowCurve,
  todWeights,
  type MoodName,
  type SwallowState,
} from "./moods";
import { Choir, Solo, type SoloNote } from "./voices";

export type { Level, Spatial } from "./engine";

/*
 * #15 The score (L6): a generative soundtrack and sound design synthesised live in WebAudio.
 *
 *   const score = new Score({ reduced: false, enabled: false, voices: q.audioVoices, level: q.level });
 *   score.attach(window, false);             // tab-hidden suspend (false: the caller brings its own gestures)
 *   score.setEnabled(on); score.unlock();    // the sound switch; unlock() inside a user gesture creates the context
 *   score.on("erupt", payload, { pan });     // every scene event (ctx.events.onAny)
 *   score.setSection("work", 0.4);           // every frame: scroll zone and its progress
 *   score.setTimeOfDay(t); score.setTrance(x); score.setStorm(x); score.setRideSpeed(x); score.setThreat(x, pan);
 *   score.update();                          // every frame
 *
 * Nothing sounds before a user gesture. The AudioContext is created inside the gesture (about 1-10 ms) and the rest
 * (buffers, impulses, the graph: about 90 ms in all) is built one small step per task after it, so no frame stalls.
 * The audio clock is the truth: update() measures time with ctx.currentTime, so a slowed scene clock never drags it.
 */

export interface ScoreOptions {
  /** The score never makes a sound (the lab's reduced-motion preview). The page passes false and starts muted. */
  reduced: boolean;
  /** Sound on (bus.sound). */
  enabled: boolean;
  /** QualityBudget.audioVoices. */
  voices: number;
  /** QualityBudget.level: sets buffer lengths, the second reverb and the formant count when the score is built. */
  level: Level;
  seed?: number;
  /** Render into this context (an OfflineAudioContext) instead of creating one on the first gesture. */
  context?: BaseAudioContext;
}

export interface ScoreDebug {
  state: string;
  enabled: boolean;
  /** One-shot sources sounding now. */
  oneShots: number;
  /** Long-lived layer sources sounding now. */
  loops: number;
  voices: number;
  voiceCap: number;
  mood: MoodName;
  zone: SectionName;
  tension: number;
  storm: number;
  trance: number;
  timeOfDay: number;
  /** Main-thread ms of each live build step. */
  buildMs: readonly number[];
}

/** An envelope easing toward a target, with separate rise and fall times. */
class Env {
  v = 0;
  target = 0;
  private up = 0.5;
  private down = 1.5;
  to(target: number, up: number, down: number) {
    this.target = target;
    this.up = up;
    this.down = down;
  }
  step(dt: number) {
    const tau = this.target > this.v ? this.up : this.down;
    this.v += (this.target - this.v) * (1 - Math.exp(-dt / Math.max(0.001, tau)));
    return this.v;
  }
}

interface Blend {
  drone: number;
  droneCut: number;
  sub: number;
  sing: number;
  choir: number;
  vowel: number;
  shimmer: number;
  bells: number;
  pulse: number;
  tempo: number;
  wind: number;
  windTone: number;
  reverb: number;
  size: number;
}
const BLEND_KEYS: readonly (keyof Blend)[] = [
  "drone",
  "droneCut",
  "sub",
  "sing",
  "choir",
  "vowel",
  "shimmer",
  "bells",
  "pulse",
  "tempo",
  "wind",
  "windTone",
  "reverb",
  "size",
];

interface Parts {
  drone: Drone;
  shimmer: Shimmer;
  pulse: Pulse;
  choir: Choir;
  solo: Solo;
  wind: Wind;
  storm: Storm;
  rumble: Rumble;
  ride: Ride;
  hum: Hum;
  glitter: Texture;
  hiss: Texture;
  tranceTex: Texture;
  trancePad: TrancePad;
  pitch: P;
  worldCut: P;
  worldQ: P;
  world: P;
  stormDuck: P;
  musicCut: P;
}

const GESTURES = ["pointerdown", "keydown", "touchend", "click"] as const;

/**
 * How to create the AudioContext after the gesture that asks for sound:
 *   "now"  iOS and iPadOS (every browser there is WebKit): inside the gesture itself, the only sure way to unlock;
 *   "soon" desktop Safari: 34 ms later (WebKit hands a gesture on to timers under a second), once the switch repaints;
 *   "warm" Chromium and Firefox (any earlier gesture counts): once the audio device is warm, see Score.warm().
 */
function unlockMode(): "now" | "soon" | "warm" {
  try {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "now";
    if (/AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/.test(ua)) return "soon";
    return typeof navigator.mediaDevices?.enumerateDevices === "function" ? "warm" : "soon";
  } catch {
    return "soon";
  }
}
const MASTER = 0.9;

export class Score {
  private readonly reduced: boolean;
  private enabled: boolean;
  private voices: number;
  private level: Level;
  private readonly seed: number;
  private readonly offline: boolean;
  private ctx: BaseAudioContext | null = null;
  private eng: AudioEngine | null = null;
  private parts: Parts | null = null;
  private win: Window | null = null;
  private gesturesArmed = false;
  private visible = true;
  private disposed = false;
  private building = false;
  private createPending = false;
  private createTimer = 0;
  private warmed: Promise<void> | null = null;
  /** Main-thread ms of each build step (debug). */
  private readonly buildMs: number[] = [];
  private buildTimer = 0;
  private buildRaf = 0;
  private suspendTimer = 0;
  private firstFade = true;

  // Inputs.
  private zone: SectionName = "hero";
  private zoneP = 0;
  private extIntensity = 0;
  private trance = 0;
  private rideSpeed = 0;
  private extStorm = 0;
  private extRumble = 0;
  private extRumbleCut = 140;
  private extHiss = 0;
  private tod = 0;
  private todLive = false;
  private threat = 0;
  private threatPan = 0;
  private threatPanOn = false;
  private pendingThump = 0;
  private pendingRoar = 0;

  // Derived state.
  private readonly weights: Record<MoodName, number> = { hero: 1, experience: 0, work: 0, contact: 0 };
  private readonly blend = {} as Blend;
  private readonly sw = neutralSwallow({} as SwallowState);
  private mood: MoodName = "hero";
  private tranceS = 0;
  private rideSpeedS = 0;
  private stormS = 0;
  private readonly tension = new Env();
  private readonly swell = new Env();
  private readonly rumble = new Env();
  private readonly hissEnv = new Env();
  private readonly rideLevel = new Env();
  private readonly glitter = new Env();
  private rumbleCut = 120;
  private rumbleCutTarget = 120;
  private rumbleGrind = 0.5;
  private rumblePan = 0;
  private rideActive = false;
  private eruptUntil = -1;
  private eruptSeen = false;
  private attackChord: readonly number[] = ATTACK.sign;
  private choirArc: readonly number[] | null = null;
  private chordIdx = 0;
  private chord: readonly number[] = MOODS.hero.chords[0];
  private lastPhrase = -1;
  private revSize = -1;
  private revWet = -1;

  // Timers, in audio time.
  private lastNow = 0;
  private nextChord = 0;
  private nextMotif = 0;
  private nextBell = 0;
  private nextGust = 0;
  private lastLightning = -10;
  private lightningSeen = false;
  private swallowBoomAt = -10;
  private bloomAt = -10;
  private prevSwallowP = 0;
  private readonly later: { t: number; fn: () => void }[] = [];

  constructor(opts: ScoreOptions) {
    this.reduced = opts.reduced;
    this.enabled = opts.enabled && !opts.reduced;
    this.voices = opts.voices;
    this.level = opts.level;
    this.seed = opts.seed ?? (Math.floor(Math.random() * 2147483647) | 0);
    this.offline = !!opts.context;
    if (opts.context && !opts.reduced) {
      this.ctx = opts.context;
      runSteps(this.buildSteps());
    }
  }

  /* ------------------------------------------------------------ lifecycle */

  /**
   * Live pages: suspend while the tab is hidden, and (with `gestures`) unlock on the first click, key or tap. The scene
   * passes false and calls unlock() from ctx.input.onGesture instead.
   */
  attach(win: Window = window, gestures = true) {
    if (this.reduced || this.offline || this.win || this.disposed) return;
    this.win = win;
    this.visible = !win.document.hidden;
    win.document.addEventListener("visibilitychange", this.onVisibility);
    if (!this.ctx && gestures) this.armGestures(true);
  }

  private armGestures(on: boolean) {
    const w = this.win;
    if (!w || on === this.gesturesArmed) return;
    this.gesturesArmed = on;
    for (const ev of GESTURES) {
      if (on) w.addEventListener(ev, this.onGesture, { capture: true, passive: true });
      else w.removeEventListener(ev, this.onGesture, { capture: true });
    }
  }

  private onGesture = () => {
    this.unlock();
    if (this.ctx) this.armGestures(false);
  };

  private onVisibility = () => {
    this.visible = !(this.win?.document.hidden ?? false);
    this.sync();
  };

  /**
   * Warm the audio device up, off the main thread. Chromium opens the output device when a page makes its first
   * AudioContext, and on a busy page that blocks the main thread: 270-650 ms measured here with the desert running
   * (10 ms on an idle page). Listing the media devices first does that work asynchronously (about 1 ms of main thread,
   * settled within ~1.4 s), after which the constructor takes 1-4 ms. No permission is asked and nothing is shown;
   * the list itself is ignored. The scene calls this on every trusted gesture (only the first one does anything).
   */
  warm() {
    if (this.warmed || this.offline || this.disposed) return;
    let p: Promise<void> = Promise.resolve();
    try {
      const md = navigator.mediaDevices;
      if (md && typeof md.enumerateDevices === "function") p = md.enumerateDevices().then(
        () => undefined,
        () => undefined,
      );
    } catch {
      /* no media devices here (an iframe sandbox): create cold */
    }
    this.warmed = p;
  }

  /**
   * Call inside a user gesture (click, key, tap) while sound is on: the first call creates the AudioContext and starts
   * the build (see unlockMode for when), later calls resume a context the browser suspended (iOS does after a call or
   * an alarm). Idempotent. The switch repaints first, and the buffers and graph are built in small steps after it.
   */
  unlock() {
    if (this.reduced || this.disposed || this.offline || !this.enabled) return;
    if (this.ctx) {
      const state = (this.ctx as AudioContext).state;
      if (state !== "running" && state !== "closed" && this.visible) this.sync();
      return;
    }
    if (this.createPending) return;
    const mode = unlockMode();
    if (mode === "now") {
      this.create();
      return;
    }
    this.createPending = true;
    const go = () => {
      if (!this.createPending) return;
      this.createPending = false;
      window.clearTimeout(this.createTimer);
      this.createTimer = 0;
      if (this.enabled && !this.disposed && !this.ctx) this.create();
    };
    if (mode === "soon") {
      this.createTimer = window.setTimeout(go, 34);
      return;
    }
    this.warm();
    const earliest = performance.now() + 34;
    void this.warmed!.then(() => window.setTimeout(go, Math.max(0, earliest - performance.now())));
    // A device that takes this long to list is not worth waiting for.
    this.createTimer = window.setTimeout(go, 2500);
  }

  private create() {
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: "interactive" });
    } catch {
      try {
        ctx = new Ctor();
      } catch {
        return;
      }
    }
    if (typeof ctx.createConstantSource !== "function" || typeof ctx.createStereoPanner !== "function") {
      void ctx.close().catch(() => undefined);
      this.disposed = true;
      return;
    }
    // iOS unlocks output only for sound started inside the gesture.
    const blip = ctx.createBufferSource();
    blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    blip.connect(ctx.destination);
    blip.start(0);
    this.ctx = ctx;
    this.startBuild();
    this.sync();
  }

  /** The sound switch. Muting fades out and suspends the context; unmuting needs unlock() if none exists yet. */
  setEnabled(on: boolean) {
    if (this.reduced) return;
    this.enabled = on;
    this.sync();
  }

  /** Sound is on, the score is built and its context is running. */
  get live() {
    const c = this.ctx;
    return !!this.parts && this.enabled && (this.offline || (!!c && (c as AudioContext).state === "running"));
  }

  /** A new quality tier: caps the cue pool, the choir and the drone voices (and, before the build, its size). */
  setQuality(voices: number, level?: Level) {
    this.voices = voices;
    if (level !== undefined && !this.ctx) this.level = level;
    const e = this.eng;
    const p = this.parts;
    if (!e || !p) return;
    e.setVoices(voices);
    const plan = voicePlan(voices, this.level);
    const t = e.ctx.currentTime;
    p.choir.limit(plan.choir, t);
    p.drone.limit(plan.drone, t);
  }

  private sync() {
    if (this.offline || !this.ctx) return;
    const ctx = this.ctx as AudioContext;
    if (ctx.state === "closed") return;
    const want = this.enabled && this.visible && !this.disposed;
    const t = ctx.currentTime;
    if (want) {
      if (this.suspendTimer) {
        window.clearTimeout(this.suspendTimer);
        this.suspendTimer = 0;
      }
      if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
      if (this.eng && this.parts) {
        const g = this.eng.out.gain;
        g.cancelScheduledValues(t);
        g.setTargetAtTime(MASTER, t, this.firstFade ? 1.1 : 0.25);
        this.firstFade = false;
      }
    } else {
      if (this.eng && this.parts) {
        const g = this.eng.out.gain;
        g.cancelScheduledValues(t);
        g.setTargetAtTime(0, t, 0.05);
      }
      if (this.suspendTimer) window.clearTimeout(this.suspendTimer);
      this.suspendTimer = window.setTimeout(
        () => {
          this.suspendTimer = 0;
          if (ctx.state === "running" && !(this.enabled && this.visible)) void ctx.suspend().catch(() => undefined);
        },
        this.visible ? 450 : 0,
      );
    }
  }

  /** Run the build one step per task, each just after a frame is drawn. */
  private startBuild() {
    if (this.building || this.eng || !this.ctx) return;
    this.building = true;
    const steps = this.buildSteps();
    const run = () => {
      this.buildTimer = 0;
      if (this.disposed) return;
      const t = performance.now();
      const done = steps.next().done;
      this.buildMs.push(Math.round(performance.now() - t));
      if (done) {
        this.building = false;
        return;
      }
      next();
    };
    const next = () => {
      this.buildRaf = window.requestAnimationFrame(() => {
        this.buildRaf = 0;
        this.buildTimer = window.setTimeout(run, 0);
      });
    };
    next();
  }

  private *buildSteps(): Generator<void, void, void> {
    if (this.disposed || this.eng || !this.ctx) return;
    const e = yield* buildEngine(this.ctx, { level: this.level, voices: this.voices, seed: this.seed });
    if (this.disposed) {
      e.dispose();
      return;
    }
    this.eng = e;
    yield;
    const plan = voicePlan(this.voices, this.level);
    const low = this.level === 0;
    const drone = new Drone(e, plan.drone, e.bed);
    const shimmer = new Shimmer(e, e.bed);
    const pulse = new Pulse(e, e.bed);
    const choir = new Choir(e, plan.choir, "tenor", plan.formants, e.voice, 0.55);
    const solo = new Solo(e, "alto", plan.formants, e.voice, 0.6);
    yield;
    this.parts = {
      drone,
      shimmer,
      pulse,
      choir,
      solo,
      wind: new Wind(e, e.amb),
      storm: new Storm(e, e.amb),
      rumble: new Rumble(e, e.sfx),
      ride: new Ride(e, e.amb),
      hum: new Hum(e, e.sfx),
      glitter: new Texture(e, e.sparkle, e.sfx, { rates: low ? [1] : [1, 1.19], type: "highpass", freq: 1500, q: 0.6, wet: 0.6, gain: 0.32 }),
      hiss: new Texture(e, e.grains, e.sfx, { rates: [1.1], type: "bandpass", freq: 2600, q: 0.6, wet: 0.2, gain: 0.32 }),
      tranceTex: new Texture(e, e.sparkle, e.overlay, { rates: [0.33], type: "bandpass", freq: 1900, q: 0.6, wet: 1, gain: 0.3 }),
      trancePad: new TrancePad(e, e.overlay),
      pitch: new P(e.pitch.offset, 0.5),
      worldCut: new P(e.worldTone.frequency, 0.01, true),
      worldQ: new P(e.worldTone.Q, 0.02),
      world: new P(e.world.gain, 0.001),
      stormDuck: new P(e.stormDuck.gain, 0.002),
      musicCut: new P(e.musicTone.frequency, 0.01, true),
    };
    const now = e.ctx.currentTime;
    this.moodWeightsNow();
    this.mood = this.dominant();
    const m = MOODS[this.mood];
    this.chordIdx = 0;
    this.chord = m.chords[0];
    const p = this.parts;
    p.drone.setChord(this.chord, now, 0.01);
    p.drone.start(now);
    p.choir.setChord(this.choirChord(), now, 0.01);
    p.shimmer.setNotes(this.highNotes(), now, 0.01);
    p.trancePad.setNotes(this.padNotes(), now, 0.01);
    this.lastNow = now;
    this.nextChord = now + rnd(e.rng, m.chordEvery[0], m.chordEvery[1]);
    this.nextMotif = now + rnd(e.rng, 9, 16);
    this.nextBell = now + 3;
    this.nextGust = now + 4;
    if (this.offline) e.out.gain.setValueAtTime(MASTER, now);
    else this.sync();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.createPending = false;
    if (this.createTimer) window.clearTimeout(this.createTimer);
    if (this.buildTimer) window.clearTimeout(this.buildTimer);
    if (this.buildRaf) window.cancelAnimationFrame(this.buildRaf);
    if (this.suspendTimer) window.clearTimeout(this.suspendTimer);
    this.armGestures(false);
    this.win?.document.removeEventListener("visibilitychange", this.onVisibility);
    this.win = null;
    const e = this.eng;
    const p = this.parts;
    if (e && p) {
      const t = e.ctx.currentTime;
      p.drone.stop(t);
      p.choir.dispose(t);
      p.solo.dispose(t);
      for (const l of [p.shimmer, p.wind, p.storm, p.rumble, p.ride, p.hum, p.glitter, p.hiss, p.tranceTex, p.trancePad]) l.dispose(t);
    }
    e?.dispose();
    this.parts = null;
    this.eng = null;
    if (this.ctx && !this.offline) void (this.ctx as AudioContext).close().catch(() => undefined);
    this.ctx = null;
    this.later.length = 0;
  }

  /* --------------------------------------------------------------- inputs */

  /** The scroll zone under the viewport centre and its progress 0..1. Call every frame. */
  setSection(name: SectionName, progress: number) {
    this.zone = name;
    this.zoneP = clamp01(progress);
  }

  /** Extra tension from the scene, 0..1 (the score also builds its own from the worm's events). */
  setIntensity(x: number) {
    this.extIntensity = clamp01(x);
  }

  /**
   * The light (bus.timeOfDay): 0 golden hour, 1 noon, 2 dusk, 3 night. The moods follow it (hero, experience, work,
   * contact), so the music turns with the sky. Until it first moves off 0 the scroll zone stands in for it.
   */
  setTimeOfDay(t: number) {
    this.tod = clamp(t, 0, 3);
    if (this.tod > 0.001) this.todLive = true;
  }

  /**
   * Something moving under the sand toward the camera (the hunt's sign): how close it is 0..1 raises the rumble and
   * the tension, and `pan` (-1..1) places the rumble. Call every frame; level 0 and no pan when nothing moves.
   */
  setThreat(level: number, pan?: number) {
    this.threat = clamp01(level);
    this.threatPanOn = pan !== undefined && Number.isFinite(pan);
    if (this.threatPanOn) this.threatPan = clamp(pan!, -1, 1);
  }

  /**
   * The legacy one-shots (DesertAudio.thump / roar). The scene sends the matching event in the same frame (thump;
   * erupt or dive), which plays it placed in space; a roar with no event (the swallow's burst) plays in update().
   */
  sfx(kind: "thump" | "roar", strength = 1) {
    if (!this.live) return;
    const s = clamp(strength, 0, 1.5);
    if (kind === "thump") this.pendingThump = Math.max(this.pendingThump, s);
    else this.pendingRoar = Math.max(this.pendingRoar, s);
  }

  /** Spice vision amount 0..1. */
  setTrance(x: number) {
    this.trance = clamp01(x);
  }

  /** Ride speed 0..1 (scroll velocity through the ride, normalised). */
  setRideSpeed(x: number) {
    this.rideSpeed = clamp01(x);
  }

  /** Storm intensity 0..1 (bus.storm); the storm zones also drive it from their progress. */
  setStorm(x: number) {
    this.extStorm = clamp01(x);
  }

  /** Legacy SFX inputs (DesertAudio.rumble / hiss): a continuous rumble and sand hiss. */
  setRumble(level: number, cutoff = 140) {
    this.extRumble = clamp01(level);
    this.extRumbleCut = cutoff;
  }

  setHiss(level: number) {
    this.extHiss = clamp01(level);
  }

  /** Testing: silence the music and ambience so cues can be heard and measured alone. */
  cuesOnly(on: boolean) {
    const e = this.eng;
    if (!e) return;
    const t = e.ctx.currentTime;
    e.music.gain.setValueAtTime(on ? 0 : 1, t);
    e.ambGain.gain.setValueAtTime(on ? 0 : 1, t);
  }

  /** The score's state, for debugging and tests. */
  debug(): ScoreDebug {
    const e = this.eng;
    const state = this.reduced ? "reduced" : !this.ctx ? "locked" : this.offline ? "offline" : (this.ctx as AudioContext).state;
    return {
      state,
      enabled: this.enabled,
      oneShots: e?.active ?? 0,
      loops: e?.loops ?? 0,
      voices: e?.voicesInUse ?? 0,
      voiceCap: e?.voiceCap ?? 0,
      mood: this.mood,
      zone: this.zone,
      tension: Math.max(this.tension.v, this.extIntensity),
      storm: this.stormS,
      trance: this.tranceS,
      timeOfDay: this.tod,
      buildMs: this.buildMs,
    };
  }

  /** Debugging and tests: the output level (RMS and peak dBFS) from an analyser created on the first call. */
  meter() {
    return this.eng ? this.eng.meter() : null;
  }

  /* --------------------------------------------------------------- events */

  /**
   * A scene event. Every event in SceneEvents has a sound; unknown events are ignored. `where` places it (pan, and
   * distance from the camera). State changes are recorded even before the first gesture; sounds are not queued.
   */
  on<K extends keyof SceneEvents>(type: K, payload?: SceneEvents[K], where?: Spatial) {
    if (this.reduced || this.disposed) return;
    // While muted (or hidden) the context is suspended: record the state, but schedule no sound to burst out later.
    const e = this.enabled && this.visible ? this.eng : null;
    const now = this.eng ? this.eng.ctx.currentTime : 0;
    const pl = payload as unknown;
    switch (type as keyof SceneEvents) {
      case "thump": {
        this.pendingThump = 0;
        const s = (pl as SceneEvents["thump"] | undefined)?.strength ?? 1;
        if (e) cue.thump(e, s, where);
        if (this.tension.target < 0.2) this.tension.to(0.2, 0.8, 6);
        break;
      }
      case "wormSignStart":
        this.tension.to(0.65, 1.5, 3);
        this.swell.to(0.5, 1.6, 2.5);
        this.attackChord = ATTACK.sign;
        this.rumble.to(0.75, 1.6, 1.2);
        this.rumbleCutTarget = 260;
        this.rumbleGrind = 0.6;
        this.rumblePan = where?.pan ?? 0;
        this.parts?.solo.fade(now);
        break;
      case "wormSignNear":
        this.tension.to(0.88, 0.5, 3);
        this.swell.to(0.8, 0.5, 2.5);
        this.attackChord = ATTACK.near;
        this.rumble.to(0.95, 0.4, 1.2);
        this.rumbleCutTarget = 340;
        this.rumbleGrind = 0.85;
        if (e) cue.riser(e, 1.1, 0.8, where);
        break;
      case "erupt": {
        const ev = pl as SceneEvents["erupt"] | undefined;
        this.pendingRoar = 0;
        if (ev?.source === "swallow") {
          this.swallowHit(now);
          break;
        }
        const far = !!ev?.finale || ev?.source === "finale";
        if (e) cue.erupt(e, far ? 0.3 : ev?.source === "hunt" ? 0.9 : 1, far, where);
        this.attackChord = ATTACK.erupt;
        if (far) {
          this.swell.to(0.35, 1.2, 4);
          this.after(now + 4, () => this.swell.to(0, 1, 5));
        } else {
          this.tension.to(1, 0.05, 5);
          this.swell.v = Math.max(this.swell.v, 0.7);
          this.swell.to(1, 0.08, 3);
          this.rumble.to(0.15, 0.06, 1.5);
          this.rumbleCutTarget = 160;
          this.hissEnv.to(0.7, 0.3, 2);
          this.after(now + 2.2, () => {
            this.swell.to(0.65, 0.5, 2.5);
            this.rumble.to(0, 0.5, 2.5);
          });
        }
        this.parts?.solo.fade(now);
        break;
      }
      case "dive": {
        const far = !!(pl as SceneEvents["dive"] | undefined)?.finale;
        this.pendingRoar = 0;
        if (e) cue.dive(e, far, where);
        if (!far) {
          this.swell.to(0.5, 0.4, 2);
          this.attackChord = ATTACK.dive;
          this.hissEnv.to(0.35, 0.3, 2);
        }
        break;
      }
      case "wormGone":
        this.swell.to(0, 1, 3.5);
        this.tension.to(0, 1, 5);
        this.rumble.to(0, 0.5, 1.5);
        this.hissEnv.to(0, 0.5, 2.5);
        // The afterglow: often the motif answers once the sand settles.
        if (e && !(pl as SceneEvents["wormGone"] | undefined)?.finale && e.rng() < 0.6) this.nextMotif = Math.min(this.nextMotif, now + 5);
        break;
      case "huntStart":
        this.tension.to(Math.max(this.tension.target, 0.4), 2, 3);
        this.swell.to(Math.max(this.swell.target, 0.28), 3, 2.5);
        this.attackChord = ATTACK.hunt;
        this.rumble.to(0.5, 2.5, 1.5);
        this.rumbleCutTarget = 220;
        this.rumbleGrind = 0.7;
        this.rumblePan = where?.pan ?? 0;
        break;
      case "huntLost":
        this.tension.to(0, 1, 3);
        this.swell.to(0, 1, 2.5);
        this.rumble.to(0, 0.5, 1.2);
        this.rumbleCutTarget = 70;
        if (e) cue.sink(e, where);
        break;
      case "huntCaught":
        this.tension.to(1, 0.1, 4);
        this.swell.to(0.85, 0.08, 2);
        this.attackChord = ATTACK.near;
        this.rumble.to(1, 0.1, 0.6);
        if (e) cue.caught(e, where);
        break;
      case "swallowStart":
        // The swallow itself is scroll-scrubbed (setSection("swallow", p)), so it plays the same both ways.
        if (e && now - this.swallowBoomAt > 3) cue.slump(e);
        break;
      case "swallowEnd":
        break;
      case "stormStart":
        if (e) cue.whoosh(e, 2.8, 160, 1400, 0.5, where ?? { pan: -0.4 });
        this.parts?.wind.gust(1);
        break;
      case "stormEnd":
        if (e) cue.whoosh(e, 3.2, 1200, 260, 0.3, where ?? { pan: 0.4 });
        break;
      case "stormLightning":
        if (e) cue.lightning(e, (pl as SceneEvents["stormLightning"] | undefined)?.intensity ?? 0.8, where);
        this.lastLightning = now;
        this.lightningSeen = true;
        break;
      case "aircraftPass":
        if (e) cue.aircraft(e, 9, where);
        break;
      case "colossusPass":
        if (e) cue.colossus(e, 22, where);
        break;
      case "rideEnter":
        this.rideActive = true;
        if (e) cue.whoosh(e, 1.6, 300, 2400, 0.3, where);
        break;
      case "rideExit":
        this.rideActive = false;
        break;
      case "rideProject":
        if (e) cue.stone(e, this.chord[0] + 12, where);
        if (this.parts) this.changeChord(now, 1.2, false);
        break;
      case "mapFlyTo":
        if (e) cue.whoosh(e, 1.2, 400, 3200, 0.35, where);
        break;
      case "spiceVisionOn":
        if (e) cue.tranceIn(e);
        break;
      case "spiceVisionOff":
        if (e) cue.tranceOut(e);
        break;
      case "eruptionStart":
        if (e) cue.eruption(e, where);
        this.eruptUntil = now + 8;
        this.eruptSeen = true;
        break;
      case "gust":
        this.parts?.wind.gust((pl as SceneEvents["gust"] | undefined)?.strength ?? 0.6);
        break;
      case "sectionChange":
      case "qualityChange":
        // Moods follow setSection every frame; tiers arrive through setQuality with the full budget.
        break;
    }
  }

  /** Sing a phrase of the motif now (the lab, or an afterglow). Returns its length in seconds. */
  motif(phrase?: number) {
    const e = this.eng;
    if (!e || !this.parts || this.parts.solo.busy) return 0;
    return this.playMotif(e.ctx.currentTime, phrase);
  }

  private after(t: number, fn: () => void) {
    this.later.push({ t, fn });
  }

  private swallowHit(now: number) {
    if (!this.eng || !this.enabled || now - this.swallowBoomAt < 3) return;
    this.swallowBoomAt = now;
    cue.swallowBoom(this.eng);
  }

  /* ----------------------------------------------------------------- music */

  /** The light when it is live, else the scroll zone. */
  private moodWeightsNow() {
    if (this.todLive || this.zone === "hero") todWeights(this.tod, this.weights);
    else moodWeights(this.zone, this.zoneP, this.weights);
  }

  private dominant(): MoodName {
    let best: MoodName = "hero";
    let w = -1;
    for (let i = 0; i < MOOD_NAMES.length; i++) {
      const m = MOOD_NAMES[i];
      if (this.weights[m] > w) {
        w = this.weights[m];
        best = m;
      }
    }
    return best;
  }

  private blendMoods() {
    const b = this.blend;
    for (let k = 0; k < BLEND_KEYS.length; k++) {
      const key = BLEND_KEYS[k];
      let v = 0;
      for (let i = 0; i < MOOD_NAMES.length; i++) {
        const m = MOOD_NAMES[i];
        const w = this.weights[m];
        if (w > 0) v += w * MOODS[m][key];
      }
      b[key] = v;
    }
  }

  /** The ambient choir sings the top of the chord, lifted, kept under A4 where the formants stay vocal. */
  private choirChord() {
    const m = MOODS[this.mood];
    const c = this.chord;
    const out: number[] = [];
    for (let i = Math.max(0, c.length - 3); i < c.length; i++) {
      let n = c[i] + m.choirLift;
      while (n > 69) n -= 12;
      out.push(n);
    }
    return out;
  }

  private highNotes() {
    return this.chord.map((n) => {
      let h = n + 36;
      while (h > 93) h -= 12;
      return h;
    });
  }

  private padNotes() {
    return this.chord.slice(-3).map((n) => n + 36);
  }

  private changeChord(now: number, tau: number, tonic: boolean) {
    const e = this.eng;
    const p = this.parts;
    if (!e || !p) return;
    const m = MOODS[this.mood];
    let idx: number;
    if (tonic) idx = 0;
    else if (this.chordIdx !== 0 && e.rng() < 0.4) idx = 0;
    else {
      idx = 1 + Math.floor(e.rng() * (m.chords.length - 1));
      if (idx === this.chordIdx) idx = (idx % (m.chords.length - 1)) + 1;
    }
    this.chordIdx = idx;
    this.chord = m.chords[idx];
    p.drone.setChord(this.chord, now, tau);
    p.shimmer.setNotes(this.highNotes(), now, tau * 1.3);
    p.trancePad.setNotes(this.padNotes(), now, tau);
    if (!this.choirArc) p.choir.setChord(this.choirChord(), now, tau * 0.7);
    this.nextChord = now + rnd(e.rng, m.chordEvery[0], m.chordEvery[1]);
  }

  private playMotif(now: number, phrase?: number) {
    const e = this.eng!;
    const p = this.parts!;
    const m = MOODS[this.mood];
    let i = phrase ?? Math.floor(e.rng() * PHRASES.length);
    if (phrase === undefined && i === this.lastPhrase) i = (i + 1) % PHRASES.length;
    i = clamp(i, 0, PHRASES.length - 1);
    this.lastPhrase = i;
    const beat = 60 / (m.motifTempo * (1 - 0.3 * this.tranceS));
    let t = now + 0.25;
    const bar = p.pulse.nextBar(this.blend.tempo || m.tempo);
    if (bar > now + 0.05 && bar < now + 4) t = bar;
    const start = t;
    const root = m.tonic + m.motifOctave;
    const notes: SoloNote[] = [];
    for (const n of PHRASES[i]) {
      notes.push({
        midi: degree(root, m.mode, n.d),
        t,
        dur: n.beats * beat,
        glide: n.glide,
        grace: n.grace ? n.grace.map((g) => degree(root, m.mode, n.d + g)) : undefined,
        vel: n.vel,
      });
      t += n.beats * beat;
    }
    p.solo.play(notes, 0.5 * m.motifLevel, 0.85, 0.25);
    return t - start;
  }

  /* ---------------------------------------------------------------- update */

  /** Call every frame. Time comes from the audio clock; `dt` is accepted for symmetry with the scene and ignored. */
  update(dt?: number) {
    void dt;
    const e = this.eng;
    const p = this.parts;
    if (!e || !p || this.disposed) return;
    if (!this.offline && (e.ctx as AudioContext).state !== "running") return;
    const now = e.ctx.currentTime;
    const step = Math.min(now - this.lastNow, 0.25);
    if (!(step > 0)) return;
    this.lastNow = now;

    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i].t <= now) {
        const l = this.later[i];
        this.later.splice(i, 1);
        l.fn();
      }
    }

    // The legacy one-shots that no event claimed this frame.
    if (this.pendingThump > 0) {
      cue.thump(e, this.pendingThump);
      this.pendingThump = 0;
    }
    if (this.pendingRoar > 0) {
      if (this.zone === "swallow") this.swallowHit(now);
      else cue.erupt(e, 0.6 * this.pendingRoar, this.pendingRoar < 0.5);
      this.pendingRoar = 0;
    }

    // Mood: blend the moods of the light (or the zones), change harmony when the dominant one changes.
    this.moodWeightsNow();
    const dom = this.dominant();
    if (dom !== this.mood) {
      this.mood = dom;
      this.changeChord(now, 1.2, true);
      this.nextMotif = Math.max(this.nextMotif, now + 6);
    }
    this.blendMoods();
    const b = this.blend;

    // Inputs.
    this.tranceS += (this.trance - this.tranceS) * (1 - Math.exp(-step / 0.12));
    this.rideSpeedS += (this.rideSpeed - this.rideSpeedS) * (1 - Math.exp(-step / 0.25));
    const zoneStorm = this.zone === "stormA" || this.zone === "stormB" ? stormCurve(this.zoneP) : 0;
    this.stormS += (Math.max(zoneStorm, this.extStorm) - this.stormS) * (1 - Math.exp(-step / 0.35));
    const storm = this.stormS;
    const trance = this.tranceS;
    const threat = this.threat;
    const T = Math.max(this.tension.step(step), this.extIntensity, threat * 0.85);

    // The swallow, a pure function of its progress, plus one-shots on forward crossings only.
    const inSwallow = this.zone === "swallow";
    const sw = inSwallow ? swallowCurve(this.zoneP, this.sw) : neutralSwallow(this.sw);
    if (inSwallow) {
      // The burst out of the pit floor (pinned 0.08, where the scene also roars) and the light at 0.8.
      const x = this.zoneP;
      if (this.prevSwallowP < 0.09 && x >= 0.09 && x < 0.3) this.swallowHit(now);
      if (this.prevSwallowP < 0.8 && x >= 0.8 && x < 0.95 && now - this.bloomAt > 3) {
        this.bloomAt = now;
        cue.bloom(e);
      }
      this.prevSwallowP = x;
    } else {
      this.prevSwallowP = this.zone === "hero" ? 0 : 1;
    }

    // Choir: the mood's pad, or the worm's arc (or the swallow's open mouth) when that is louder.
    const swell = Math.max(this.swell.step(step), threat * 0.6);
    const arc = Math.max(swell, sw.choir);
    const amb = b.choir * sw.bed * (1 - 0.6 * storm) * (1 - 0.5 * trance);
    const arcLevel = arc * 0.95;
    const useArc = arc > 0.05 && arcLevel >= amb;
    const arcChord = useArc ? (sw.choir > swell ? ATTACK.swallow : this.attackChord) : null;
    if (arcChord !== this.choirArc) {
      this.choirArc = arcChord;
      p.choir.setChord(arcChord ?? this.choirChord(), now, arcChord ? 0.3 : 1);
    }
    const vowel = !useArc ? b.vowel : sw.choir > swell ? sw.vowel : lerp(0.9, 0.05, clamp01(arc * 1.25));
    p.choir.update(now, step, Math.max(amb, arcLevel), vowel, useArc ? 0.15 : 0.9);

    // Bed.
    p.drone.update(now, step, {
      level: b.drone * sw.bed * (1 - 0.3 * storm),
      cut: b.droneCut * (1 + 1.4 * T),
      sub: (b.sub + 0.3 * T) * (0.4 + 0.6 * sw.bed),
      sing: b.sing * sw.bed * (1 - 0.5 * storm),
    });
    p.shimmer.update(now, step, b.shimmer * sw.bed * (1 - storm) + 0.25 * this.glitter.v);
    const riding = this.rideLevel.v;
    const pulse = b.pulse * sw.bed * (1 - storm) * (1 - 0.4 * trance) * (riding > 0.1 ? 0.8 + 0.4 * this.rideSpeedS : 1);
    p.pulse.update(now, pulse, b.tempo * (1 - 0.45 * trance), this.chord[0], this.level > 0);
    if (now >= this.nextBell) {
      const lv = b.bells * sw.bed * (1 - storm);
      if (lv > 0.03 && T < 0.3) {
        bell(e, pick(e.rng, this.chord) + 24 + (e.rng() < 0.4 ? 12 : 0), lv * rnd(e.rng, 0.5, 1), { pan: rnd(e.rng, -0.7, 0.7) });
        this.nextBell = now + clamp(poisson(e.rng, 4.2 / Math.max(0.1, b.bells)), 1.6, 16);
      } else this.nextBell = now + 1;
    }
    if (now >= this.nextChord) this.changeChord(now, rnd(e.rng, 1.6, 2.6), false);

    // Wind: natural gusts, storm gusts, the ride's headwind.
    if (now >= this.nextGust) {
      p.wind.gust(rnd(e.rng, 0.25, 0.8) * Math.min(1, b.wind * 1.4));
      this.nextGust = now + clamp(poisson(e.rng, 9), 3, 24);
    }
    if (storm > 0.2 && e.rng() < step * 1.5 * storm) p.wind.gust(0.6 + 0.4 * e.rng());
    p.wind.update(
      now,
      step,
      b.wind * (0.3 + 0.7 * sw.bed) + 0.25 * storm + 0.35 * riding * this.rideSpeedS,
      clamp01(b.windTone + 0.25 * this.rideSpeedS * riding + 0.2 * storm),
    );

    // Storm, and the music ducking under it.
    p.storm.update(now, step, storm);
    p.stormDuck.to(1 - 0.72 * storm, now, 0.3);
    p.musicCut.to(elerp(20000, 1100, storm), now, 0.3);
    // Fallback crackle, only if the scene never sends its own lightning.
    if (!this.lightningSeen && storm > 0.5 && now - this.lastLightning > 2.5 && e.rng() < step * 0.7) {
      cue.lightning(e, rnd(e.rng, 0.4, 1));
      this.lastLightning = now;
    }

    // The worm under the sand, the sand streaming off it, the swallow's hum.
    this.rumbleCut += (this.rumbleCutTarget - this.rumbleCut) * (1 - Math.exp(-step / 0.8));
    const rl = Math.max(this.rumble.step(step), this.extRumble, sw.tremble * 0.75, threat * 0.9);
    const cut = Math.max(this.rumbleCut, this.extRumble > 0.01 ? this.extRumbleCut : 0, 90 + 220 * sw.tremble, 120 + 260 * threat);
    if (this.threatPanOn) this.rumblePan += (this.threatPan - this.rumblePan) * (1 - Math.exp(-step / 0.3));
    p.rumble.update(now, step, rl, cut, this.rumbleGrind, this.rumblePan);
    p.hiss.update(now, step, Math.max(this.hissEnv.step(step), this.extHiss));
    p.hum.update(now, step, sw.hum, sw.humNote, sw.humCut);

    // The ride.
    this.rideLevel.to(this.rideActive ? 1 : 0, 0.8, 1.2);
    p.ride.update(now, step, this.rideLevel.step(step), this.rideSpeedS);

    // The spice eruption's glitter lingers while you stay at the end of the work.
    const erupting = now < this.eruptUntil || (this.eruptSeen && this.zone === "work" && this.zoneP > 0.88);
    this.glitter.to(erupting ? 1 : 0, 1.2, 2.5);
    p.glitter.update(now, step, this.glitter.step(step));

    // Spice vision: the world bends down in pitch, a resonant sweep closes the dry sound, the space grows.
    p.tranceTex.update(now, step, trance, 1, 0.25);
    p.trancePad.update(now, step, trance);
    p.pitch.to(-170 * trance, now, 0.18);
    const tranceCut = elerp(20000, 1500, Math.pow(trance, 0.85));
    p.worldCut.to(Math.min(sw.cut, tranceCut), now, 0.08);
    p.worldQ.to(0.6 + 4 * trance * (1 - trance) + 0.5 * trance, now, 0.1);
    p.world.to(sw.world, now, 0.08);
    const size = lerp(b.size, 1, trance);
    const wet = lerp(b.reverb, 1.05, trance);
    if (Math.abs(size - this.revSize) > 0.01 || Math.abs(wet - this.revWet) > 0.01) {
      this.revSize = size;
      this.revWet = wet;
      e.setReverb(size, wet, now, 0.3);
    }

    // The motif, when the desert is quiet enough to hear it.
    if (now >= this.nextMotif) {
      const m = MOODS[this.mood];
      const quiet = T < 0.25 && storm < 0.15 && !inSwallow && trance < 0.4 && !p.solo.busy;
      if (m.motifEvery && quiet) {
        const len = this.playMotif(now);
        this.nextMotif = now + len + rnd(e.rng, m.motifEvery[0], m.motifEvery[1]);
      } else this.nextMotif = now + 3;
    }
  }
}
