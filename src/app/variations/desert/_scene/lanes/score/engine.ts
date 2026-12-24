import {
  clamp,
  clamp01,
  crackleBuffer,
  dbToGain,
  elerp,
  grainBuffer,
  impulseSteps,
  makeRng,
  noiseBuffer,
  pulseWave,
  safetyCurve,
  softCurve,
  sparkleBuffer,
  voiceWave,
  type Rng,
} from "./dsp";

/*
 * The score's audio engine (L6). One graph, built once per context:
 *
 *   bed ─ bedDuck ─ stormDuck ─┐
 *   voice ─────────────────────┴ musicTone ─ music ─┐
 *   amb ─ ambGain ──────────────────────────────────┼ dry ─ worldTone ─ world ─ glue ─ limiter ─ clip ─ out ─ speakers
 *   sfx ────────────────────────────────────────────┘                    │
 *   send ─ hall / vast convolvers ─ hp ─ lp ─ return ───────────────────┘
 *   overlay (spice vision shimmer) ───────────────────────────────────────────┘ (joins at glue)
 *
 * worldTone and world are the whole-world filter and fader (swallow darkness, spice vision sweep). The reverb return
 * skips worldTone, so the sweep dries the direct sound while the tail stays wide. `pitch` is a constant source wired
 * to the detune of every oscillator and buffer the score plays: one param bends the whole world (slowed time).
 */

export type Level = 0 | 1 | 2 | 3;

/** Where a sound sits: pan -1..1 and distance 0 (close) to 1 (far: quieter, duller, wetter). */
export interface Spatial {
  pan?: number;
  dist?: number;
}

export interface EngineConfig {
  level: Level;
  /** QualityBudget.audioVoices. */
  voices: number;
  seed: number;
}

/** How the tier's voice budget is spent. */
export function voicePlan(voices: number, level: Level) {
  const v = Math.max(4, voices);
  return {
    drone: clamp(Math.floor(v / 5) + 1, 2, 5),
    choir: clamp(Math.round(v * 0.38), 2, 9),
    cues: clamp(Math.round(v / 2) + 1, 4, 12),
    formants: (level === 0 ? 3 : 5) as 3 | 5,
  };
}

/** The generated material every layer plays from: noise, textures and the two reverb impulses. */
export interface EngineAssets {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
  crackle: AudioBuffer;
  sparkle: AudioBuffer;
  grains: AudioBuffer;
  hall: AudioBuffer;
  /** The vast space (spice vision): 8.5 s on high and ultra, 5.5 s on medium, none on low. */
  vast: AudioBuffer | null;
}

/**
 * Build an engine one step at a time: each step (a buffer, half an impulse, the graph, one convolver) costs 3-25 ms on
 * a laptop, so the live score runs one per task and the frame rate never notices. `runSteps` does it all at once.
 */
export function* buildEngine(ctx: BaseAudioContext, cfg: EngineConfig): Generator<void, AudioEngine, void> {
  const rng = makeRng(cfg.seed);
  const low = cfg.level === 0;
  const nlen = low ? 4 : 7;
  const white = noiseBuffer(ctx, rng, "white", nlen);
  yield;
  const pink = noiseBuffer(ctx, rng, "pink", nlen);
  yield;
  const brown = noiseBuffer(ctx, rng, "brown", nlen);
  yield;
  const crackle = crackleBuffer(ctx, rng, low ? 2 : 3);
  yield;
  const sparkle = sparkleBuffer(ctx, rng, low ? 3 : 5);
  yield;
  const grains = grainBuffer(ctx, rng, low ? 2.5 : 4);
  yield;
  const hall = yield* impulseSteps(ctx, rng, low ? 2.4 : 3.6, { bright: 7200, dark: 850 });
  yield;
  const vast = low ? null : yield* impulseSteps(ctx, rng, cfg.level === 1 ? 5.5 : 8.5, { pre: 0.045, bright: 5200, dark: 600, taps: 6 });
  yield;
  const e = new AudioEngine(ctx, cfg, rng, { white, pink, brown, crackle, sparkle, grains, hall, vast });
  yield;
  // Handing a convolver its impulse prepares the FFT partitions on the main thread: one per task.
  e.loadImpulse("hall");
  if (vast) {
    yield;
    e.loadImpulse("vast");
  }
  return e;
}

const FLOOR = 0.0001;

/** Exponential attack-decay from silence to `peak` and back. */
export function ad(p: AudioParam, t: number, peak: number, attack: number, decay: number) {
  p.setValueAtTime(FLOOR, t);
  p.exponentialRampToValueAtTime(Math.max(FLOOR * 2, peak), t + Math.max(0.001, attack));
  p.exponentialRampToValueAtTime(FLOOR, t + Math.max(0.001, attack) + Math.max(0.005, decay));
}

/** Shape a fresh param over [t, t + dur] with fn(0..1). */
export function shape(p: AudioParam, t: number, dur: number, fn: (x: number) => number, n = 64) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = fn(i / (n - 1));
  p.setValueCurveAtTime(c, t, dur);
}

/** A param written at control rate: skips writes that would not change anything audible. */
export class P {
  private last = NaN;
  constructor(
    readonly param: AudioParam,
    private readonly eps = 0.002,
    private readonly rel = false,
  ) {}
  to(v: number, t: number, tau: number) {
    const l = this.last;
    if (l === l) {
      const d = this.rel ? Math.abs(v - l) / Math.max(1e-6, Math.abs(l)) : Math.abs(v - l);
      if (d <= this.eps) return;
    }
    this.last = v;
    this.param.setTargetAtTime(v, t, tau);
  }
  set(v: number, t: number) {
    this.last = v;
    this.param.setValueAtTime(v, t);
  }
}

/** One one-shot sound: a level bus with its sources. The voice pool can steal it (a quick fade, then stop). */
export class Cue {
  readonly out: GainNode;
  readonly t: number;
  private tail: AudioNode;
  private extra: AudioNode[] = [];
  private sources: AudioScheduledSourceNode[] = [];
  private live = 0;
  private done = false;

  constructor(
    private readonly eng: AudioEngine,
    t: number,
    dest: AudioNode,
    where: Spatial | undefined,
    wet: number,
  ) {
    const ctx = eng.ctx;
    this.t = t;
    const dist = clamp01(where?.dist ?? 0);
    const pan = clamp(where?.pan ?? 0, -1, 1);
    this.out = ctx.createGain();
    this.out.gain.value = 1 - 0.6 * dist;
    let node: AudioNode = this.out;
    if (dist > 0.02) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = elerp(18000, 1400, dist);
      node.connect(lp);
      node = lp;
      this.extra.push(lp);
    }
    if (Math.abs(pan) > 0.01) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(p);
      node = p;
      this.extra.push(p);
    }
    node.connect(dest);
    const w = wet * (1 + 0.8 * dist);
    if (w > 0.001) {
      const s = ctx.createGain();
      s.gain.value = w;
      node.connect(s);
      s.connect(eng.send);
      this.extra.push(s);
    }
    this.tail = node;
  }

  /**
   * Start a source at `start` (buffer sources from `offset` seconds) and stop it at `stop`. Its nodes are released
   * when the last source ends.
   */
  play<T extends AudioScheduledSourceNode>(src: T, start: number, stop: number, offset?: number): T {
    this.sources.push(src);
    this.live++;
    this.eng.active++;
    src.onended = () => {
      this.eng.active--;
      if (--this.live <= 0) this.release();
    };
    const at = Math.max(start, this.eng.ctx.currentTime);
    if (offset !== undefined && "buffer" in src) (src as unknown as AudioBufferSourceNode).start(at, offset);
    else src.start(at);
    src.stop(Math.max(stop, at + 0.01));
    return src;
  }

  kill(t: number) {
    this.out.gain.setTargetAtTime(0, t, 0.015);
    for (const s of this.sources) {
      try {
        s.stop(t + 0.1);
      } catch {
        /* never started */
      }
    }
  }

  private release() {
    if (this.done) return;
    this.done = true;
    this.out.disconnect();
    this.tail.disconnect();
    for (const n of this.extra) n.disconnect();
    this.extra.length = 0;
    this.sources.length = 0;
  }
}

type PoolEntry = { end: number; prio: number; cue: Cue };

export class AudioEngine {
  readonly ctx: BaseAudioContext;
  readonly rng: Rng;
  readonly level: Level;
  /** One-shot sources sounding right now (debug). */
  active = 0;
  /** Long-lived sources (layers) sounding right now (debug). */
  loops = 0;
  private cap: number;
  private pool: PoolEntry[] = [];

  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly crackle: AudioBuffer;
  readonly sparkle: AudioBuffer;
  readonly grains: AudioBuffer;
  readonly voiceWave: PeriodicWave;
  readonly pulseWave: PeriodicWave;
  readonly soft: Float32Array<ArrayBuffer>;
  readonly hard: Float32Array<ArrayBuffer>;

  readonly bed: GainNode;
  readonly voice: GainNode;
  readonly amb: GainNode;
  readonly sfx: GainNode;
  readonly overlay: GainNode;
  readonly send: GainNode;
  readonly bedDuck: GainNode;
  readonly stormDuck: GainNode;
  readonly musicTone: BiquadFilterNode;
  readonly music: GainNode;
  readonly ambGain: GainNode;
  readonly worldTone: BiquadFilterNode;
  readonly world: GainNode;
  readonly out: GainNode;
  readonly pitch: ConstantSourceNode;
  private readonly revA: GainNode;
  private readonly revB: GainNode | null;
  private readonly revReturn: GainNode;
  private readonly hall: ConvolverNode;
  private readonly vast: ConvolverNode | null;
  private readonly impulses: { hall: AudioBuffer; vast: AudioBuffer | null };
  private readonly nodes: AudioNode[] = [];
  private analyser: AnalyserNode | null = null;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;

  /** Use `buildEngine` (it makes the assets); the convolvers stay empty until `loadImpulse`. */
  constructor(ctx: BaseAudioContext, cfg: EngineConfig, rng: Rng, assets: EngineAssets) {
    this.ctx = ctx;
    this.level = cfg.level;
    this.rng = rng;
    this.cap = voicePlan(cfg.voices, cfg.level).cues;

    this.white = assets.white;
    this.pink = assets.pink;
    this.brown = assets.brown;
    this.crackle = assets.crackle;
    this.sparkle = assets.sparkle;
    this.grains = assets.grains;
    this.impulses = { hall: assets.hall, vast: assets.vast };
    this.voiceWave = voiceWave(ctx);
    this.pulseWave = pulseWave(ctx, 0.3);
    this.soft = softCurve(2.2);
    this.hard = softCurve(5);

    // Master: gentle glue, a limiter, then a clipper that is linear below -1.1 dBFS and can never reach 0 dBFS.
    this.out = this.keep(ctx.createGain());
    this.out.gain.value = 0;
    const clip = this.keep(ctx.createWaveShaper());
    clip.curve = safetyCurve();
    clip.oversample = "none";
    const limiter = this.keep(ctx.createDynamicsCompressor());
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    const glue = this.keep(ctx.createDynamicsCompressor());
    glue.threshold.value = -18;
    glue.knee.value = 10;
    glue.ratio.value = 2;
    glue.attack.value = 0.03;
    glue.release.value = 0.35;
    glue.connect(limiter);
    limiter.connect(clip);
    clip.connect(this.out);
    this.out.connect(ctx.destination);
    // Both compressors add automatic makeup gain (about +5.4 and +3.4 dB in Chromium and Firefox): trim it back
    // so quiet material passes at roughly unity and the levels set in each layer are the levels you hear.
    const trim = this.gain(dbToGain(-8.8), glue);

    this.world = this.gain(1, trim);
    this.worldTone = this.filter("lowpass", 20000, 0.6, this.world);
    const dry = this.gain(1, this.worldTone);
    this.music = this.gain(1, dry);
    this.musicTone = this.filter("lowpass", 20000, 0.6, this.music);
    this.voice = this.gain(1, this.musicTone);
    this.stormDuck = this.gain(1, this.musicTone);
    this.bedDuck = this.gain(1, this.stormDuck);
    this.bed = this.gain(1, this.bedDuck);
    this.ambGain = this.gain(1, dry);
    this.amb = this.gain(1, this.ambGain);
    this.sfx = this.gain(1, dry);
    this.overlay = this.gain(1, trim);

    // Reverb: a hall, and on every tier but low a vast space; spice vision crossfades toward the vast one.
    this.send = this.gain(1);
    this.revReturn = this.gain(0.9, this.world);
    const lp = this.filter("lowpass", 7000, 0.5, this.revReturn);
    const hp = this.filter("highpass", 140, 0.6, lp);
    const revOut = this.gain(1, hp);
    this.hall = this.keep(ctx.createConvolver());
    this.revA = this.gain(1, revOut);
    this.send.connect(this.hall);
    this.hall.connect(this.revA);
    if (assets.vast) {
      this.vast = this.keep(ctx.createConvolver());
      this.revB = this.gain(0, revOut);
      this.send.connect(this.vast);
      this.vast.connect(this.revB);
    } else {
      this.vast = null;
      this.revB = null;
    }

    this.pitch = ctx.createConstantSource();
    this.pitch.offset.value = 0;
    this.pitch.start();
  }

  /** Give a reverb its impulse (until then it is silent). */
  loadImpulse(which: "hall" | "vast") {
    const node = which === "hall" ? this.hall : this.vast;
    const buf = this.impulses[which];
    if (node && buf && !node.buffer) node.buffer = buf;
  }

  /**
   * Debugging and tests (?debug=score): the output level after the master fader, read from an AnalyserNode that is
   * only created on the first call. RMS and peak in dBFS over the last ~43 ms.
   */
  meter() {
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.meterBuf = new Float32Array(this.analyser.fftSize);
      this.out.connect(this.analyser);
    }
    const d = this.meterBuf!;
    this.analyser.getFloatTimeDomainData(d);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      sum += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    const db = (x: number) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
    return { rms: db(Math.sqrt(sum / d.length)), peak: db(peak) };
  }

  private keep<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }

  /* ------------------------------------------------------------ builders */

  /** When to schedule a sound triggered now. */
  at(delay = 0) {
    return this.ctx.currentTime + 0.006 + delay;
  }

  gain(v = 1, dest?: AudioNode) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    if (dest) g.connect(dest);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.707, dest?: AudioNode) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (dest) f.connect(dest);
    return f;
  }

  panner(pan: number, dest?: AudioNode) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    if (dest) p.connect(dest);
    return p;
  }

  shaper(curve: Float32Array<ArrayBuffer>, dest?: AudioNode) {
    const s = this.ctx.createWaveShaper();
    s.curve = curve;
    if (dest) s.connect(dest);
    return s;
  }

  /** An oscillator that follows the world pitch. */
  osc(type: OscillatorType | PeriodicWave, freq: number, detune = 0) {
    const o = this.ctx.createOscillator();
    if (typeof type === "string") o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.value = freq;
    o.detune.value = detune;
    this.pitch.connect(o.detune);
    return o;
  }

  /** A buffer source that follows the world pitch. */
  buffer(buf: AudioBuffer, loop = false, rate = 1) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = loop;
    s.playbackRate.value = rate;
    if (s.detune) this.pitch.connect(s.detune);
    return s;
  }

  /** A random start offset into a loopable buffer. */
  offset(buf: AudioBuffer) {
    return this.rng() * buf.duration * 0.9;
  }

  /** Start a long-lived source (counted for debugging). `onEnd` runs once it has stopped, to disconnect its nodes. */
  startLoop(src: AudioScheduledSourceNode, t: number, offset?: number, onEnd?: () => void) {
    this.loops++;
    src.onended = () => {
      this.loops--;
      onEnd?.();
    };
    const at = Math.max(t, this.ctx.currentTime);
    if (offset !== undefined && "buffer" in src) (src as AudioBufferSourceNode).start(at, offset);
    else src.start(at);
  }

  /** Stop long-lived sources at t; their onEnd callbacks release the nodes. */
  stopAll(srcs: readonly (AudioScheduledSourceNode | null)[], t: number) {
    for (const s of srcs) {
      if (!s) continue;
      try {
        s.stop(Math.max(t, this.ctx.currentTime));
      } catch {
        /* never started */
      }
    }
  }

  /* ---------------------------------------------------------- voice pool */

  setVoices(voices: number) {
    this.cap = voicePlan(voices, this.level).cues;
  }

  /** Claim a one-shot voice. When the pool is full, the lowest-priority, oldest cue at or below `prio` is stolen. */
  cue(prio: number, dur: number, dest: AudioNode, where?: Spatial, wet = 0): Cue | null {
    const now = this.ctx.currentTime;
    const pool = this.pool;
    for (let i = pool.length - 1; i >= 0; i--) if (pool[i].end <= now) pool.splice(i, 1);
    if (pool.length >= this.cap) {
      let idx = -1;
      for (let i = 0; i < pool.length; i++) {
        const e = pool[i];
        if (e.prio > prio) continue;
        if (idx < 0 || e.prio < pool[idx].prio || (e.prio === pool[idx].prio && e.end < pool[idx].end)) idx = i;
      }
      if (idx < 0) return null;
      pool[idx].cue.kill(now);
      pool.splice(idx, 1);
    }
    const t = this.at();
    const c = new Cue(this, t, dest, where, wet);
    pool.push({ end: t + dur, prio, cue: c });
    return c;
  }

  get voicesInUse() {
    const now = this.ctx.currentTime;
    let n = 0;
    for (const e of this.pool) if (e.end > now) n++;
    return n;
  }

  get voiceCap() {
    return this.cap;
  }

  /* ------------------------------------------------------------ controls */

  /** Duck the music bed for a big hit. */
  duck(db: number, t: number, hold: number, release: number) {
    const g = this.bedDuck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(dbToGain(db), t, 0.03);
    g.setTargetAtTime(1, t + hold, release / 3);
  }

  /** Reverb size 0 (hall) .. 1 (vast) and wet amount 0..1. */
  setReverb(size: number, wet: number, t: number, tau: number) {
    const s = clamp01(size);
    const w = clamp(wet, 0, 1.5);
    if (this.revB) {
      this.revA.gain.setTargetAtTime(Math.cos((s * Math.PI) / 2) * w, t, tau);
      this.revB.gain.setTargetAtTime(Math.sin((s * Math.PI) / 2) * w * 1.15, t, tau);
    } else {
      this.revA.gain.setTargetAtTime(w * (1 + 0.5 * s), t, tau);
    }
  }

  dispose() {
    try {
      this.pitch.stop();
    } catch {
      /* already stopped */
    }
    for (const e of this.pool) e.cue.kill(this.ctx.currentTime);
    this.pool.length = 0;
    this.analyser?.disconnect();
    this.analyser = null;
    this.out.disconnect();
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = 0;
  }
}
