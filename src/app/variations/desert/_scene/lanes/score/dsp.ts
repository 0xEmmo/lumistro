/*
 * Score DSP helpers (L6): deterministic randomness, music maths, and every buffer the score plays, generated once in
 * JS when the score starts. Nothing here touches the DOM, so it runs the same in an AudioContext and in an
 * OfflineAudioContext (the verification renders).
 */

export type Rng = () => number;

/** mulberry32: small, fast and deterministic, so a seed reproduces a render exactly. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rnd = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
export function pick<T>(rng: Rng, list: readonly T[]): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}
export function gauss(rng: Rng) {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
/** Seconds to the next event of a Poisson process with this mean interval. */
export const poisson = (rng: Rng, mean: number) => -Math.log(1 - rng() * 0.999) * mean;

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Exponential interpolation, for frequencies. */
export const elerp = (a: number, b: number, t: number) => a * Math.pow(b / a, t);
export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
export const dbToGain = (db: number) => Math.pow(10, db / 20);

/** Ornstein-Uhlenbeck drift: a mean-reverting random walk, for organic motion that never repeats. */
export class Drift {
  value: number;
  constructor(
    private readonly rng: Rng,
    public mean = 0,
    public rate = 0.3,
    public sigma = 0.3,
  ) {
    this.value = mean;
  }
  step(dt: number) {
    this.value += (this.mean - this.value) * Math.min(1, this.rate * dt) + this.sigma * Math.sqrt(dt) * gauss(this.rng);
    return this.value;
  }
}

/* ------------------------------------------------------------------ music */

export const MODES = {
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
} as const;
export type Mode = readonly number[];

/** Scale degree (0 = tonic, 7 = octave, negatives allowed) to a MIDI note. */
export function degree(root: number, mode: Mode, d: number) {
  const o = Math.floor(d / 7);
  const i = ((d % 7) + 7) % 7;
  return root + 12 * o + mode[i];
}

/* ---------------------------------------------------------------- buffers */

function normalizeRms(d: Float32Array, target: number) {
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  const rms = Math.sqrt(s / Math.max(1, d.length));
  if (rms > 1e-9) {
    const k = target / rms;
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}

function normalizePeak(d: Float32Array, target: number) {
  let p = 0;
  for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
  if (p > 1e-9) {
    const k = target / p;
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}

/** One-pole high-pass in place (removes DC and sub-sonic drift). */
function highpass(d: Float32Array, hz: number, sr: number) {
  const r = Math.exp((-2 * Math.PI * hz) / sr);
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = r * (y1 + x - x1);
    x1 = x;
    y1 = y;
    d[i] = y;
  }
}

/** Write `raw` (length len + fade) into `out` (length len) so that it loops with no seam. */
function seamless(raw: Float32Array, out: Float32Array, fade: number) {
  const len = out.length;
  for (let i = 0; i < len; i++) out[i] = raw[i];
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    out[i] = raw[i] * Math.sqrt(k) + raw[len + i] * Math.sqrt(1 - k);
  }
}

export type NoiseKind = "white" | "pink" | "brown";

/** A loopable mono noise buffer at -14 dBFS RMS. */
export function noiseBuffer(ctx: BaseAudioContext, rng: Rng, kind: NoiseKind, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(256, Math.floor(sr * seconds));
  const fade = Math.floor(sr * 0.05);
  const raw = new Float32Array(len + fade);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let last = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = rng() * 2 - 1;
    if (kind === "white") raw[i] = w;
    else if (kind === "pink") {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      raw[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
    } else {
      last = (last + 0.02 * w) / 1.02;
      raw[i] = last;
    }
  }
  highpass(raw, kind === "brown" ? 18 : 10, sr);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  seamless(raw, d, fade);
  normalizeRms(d, 0.2);
  return buf;
}

/** Run a step generator (see `impulseSteps`, `buildEngine`) to the end, now. */
export function runSteps<T>(steps: Generator<void, T, void>): T {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

export interface ImpulseOptions {
  pre?: number;
  bright?: number;
  dark?: number;
  taps?: number;
}

/** A stereo reverb impulse, now. */
export function impulseBuffer(ctx: BaseAudioContext, rng: Rng, seconds: number, opts: ImpulseOptions = {}): AudioBuffer {
  return runSteps(impulseSteps(ctx, rng, seconds, opts));
}

/**
 * A stereo reverb impulse: decorrelated noise under an exponential decay that reaches -60 dB at `seconds`, darkening
 * over time (high frequencies die first), with a handful of early reflections after a short pre-delay. A long one takes
 * 10-20 ms on a laptop, so it yields after each channel and the live score spreads it over two tasks.
 */
export function* impulseSteps(
  ctx: BaseAudioContext,
  rng: Rng,
  seconds: number,
  opts: ImpulseOptions = {},
): Generator<void, AudioBuffer, void> {
  const sr = ctx.sampleRate;
  const pre = Math.floor((opts.pre ?? 0.022) * sr);
  const len = pre + Math.floor(seconds * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const bright = opts.bright ?? 8000;
  const dark = opts.dark ?? 900;
  const taps = opts.taps ?? 12;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    let a = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      if (((i - pre) & 31) === 0) {
        const fc = dark + (bright - dark) * Math.exp((-4 * t) / seconds);
        a = Math.exp((-2 * Math.PI * fc) / sr);
      }
      lp = (1 - a) * (rng() * 2 - 1) + a * lp;
      const env = Math.exp((-6.91 * t) / seconds);
      const onset = t < 0.018 ? t / 0.018 : 1;
      d[i] = lp * env * onset;
    }
    for (let k = 0; k < taps; k++) {
      const at = pre + Math.floor((0.003 + rng() * 0.07) * sr);
      const amp = (0.2 + 0.45 * rng()) * (1 - k / (taps + 2)) * (rng() < 0.5 ? -1 : 1);
      for (let j = 0; j < 28 && at + j < len; j++) d[at + j] += amp * Math.exp(-j / 6) * (0.4 + 0.6 * rng());
    }
    if (c === 0) yield;
  }
  return buf;
}

/** Static electricity: sparse ticks, sudden dense bursts and the odd loud snap. Loopable, stereo. */
export function crackleBuffer(ctx: BaseAudioContext, rng: Rng, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let t = 0;
    let burst = 0;
    for (;;) {
      if (burst <= 0 && rng() < 0.06) burst = 0.02 + rng() * 0.12;
      const dt = poisson(rng, burst > 0 ? 1 / 1500 : 1 / 110);
      t += dt;
      burst -= dt;
      if (t >= seconds) break;
      const i0 = Math.floor(t * sr);
      const big = rng() < 0.03;
      const amp = big ? 0.6 + 0.4 * rng() : Math.pow(rng(), 3) * 0.5;
      const n = Math.max(2, Math.floor(sr * (big ? 0.002 + rng() * 0.006 : 0.0001 + rng() * 0.0012)));
      for (let j = 0; j < n; j++) d[(i0 + j) % len] += amp * (rng() * 2 - 1) * Math.exp((-4 * j) / n);
    }
    highpass(d, 300, sr);
    normalizePeak(d, 0.9);
  }
  return buf;
}

/** Glitter: little bell-like sine grains between 1.8 and 9.5 kHz, scattered across the stereo field. Loopable. */
export function sparkleBuffer(ctx: BaseAudioContext, rng: Rng, seconds: number, density = 55): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  let t = 0;
  for (;;) {
    t += poisson(rng, 1 / density);
    if (t >= seconds) break;
    const f = 1800 * Math.pow(2, rng() * 2.4);
    const dur = 0.03 + rng() * 0.2;
    const amp = 0.2 + 0.8 * rng() * rng();
    const pan = rng();
    const gl = Math.cos((pan * Math.PI) / 2) * amp;
    const gr = Math.sin((pan * Math.PI) / 2) * amp;
    const i0 = Math.floor(t * sr);
    const n = Math.floor(dur * sr);
    const att = Math.max(1, Math.floor(sr * (0.001 + rng() * 0.003)));
    // Two recursive sine oscillators (fundamental and a bell partial at 2.76x).
    const w1 = (2 * Math.PI * f) / sr;
    const w2 = Math.min(Math.PI * 0.95, w1 * 2.76);
    const c1 = 2 * Math.cos(w1);
    const c2 = 2 * Math.cos(w2);
    let a1 = -Math.sin(w1);
    let a2 = -Math.sin(2 * w1);
    let b1 = -Math.sin(w2);
    let b2 = -Math.sin(2 * w2);
    const decay = Math.exp(-6 / n);
    let env = 1;
    for (let j = 0; j < n; j++) {
      const y1 = c1 * a1 - a2;
      a2 = a1;
      a1 = y1;
      const y2 = c2 * b1 - b2;
      b2 = b1;
      b1 = y2;
      env *= decay;
      const e = (j < att ? j / att : 1) * env;
      const s = (y1 * 0.8 + y2 * 0.22) * e;
      const k = (i0 + j) % len;
      L[k] += s * gl;
      R[k] += s * gr;
    }
  }
  normalizePeak(L, 0.85);
  normalizePeak(R, 0.85);
  return buf;
}

/** Sand: a dense rain of tiny grain ticks. Played slow it grinds, played fast it hisses. Loopable, stereo. */
export function grainBuffer(ctx: BaseAudioContext, rng: Rng, seconds: number, density = 2600): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let t = 0;
    for (;;) {
      t += poisson(rng, 1 / density);
      if (t >= seconds) break;
      const i0 = Math.floor(t * sr);
      const amp = Math.pow(rng(), 2.2) * (rng() < 0.5 ? -1 : 1);
      const n = 2 + Math.floor(rng() * 5);
      for (let j = 0; j < n; j++) d[(i0 + j) % len] += amp * Math.exp(-j * 0.9) * (j & 1 ? -0.6 : 1);
    }
    highpass(d, 250, sr);
    normalizeRms(d, 0.18);
  }
  return buf;
}

/* ----------------------------------------------------------- waves, curves */

/** A soft, voice-like source: harmonics falling a little faster than a sawtooth's. */
export function voiceWave(ctx: BaseAudioContext): PeriodicWave {
  const n = 96;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) imag[k] = Math.pow(k, -1.15) * (k % 2 === 0 ? 0.9 : 1);
  return ctx.createPeriodicWave(real, imag);
}

/** A band-limited pulse with the given duty cycle, tapered so it does not fizz. */
export function pulseWave(ctx: BaseAudioContext, duty: number): PeriodicWave {
  const n = 64;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) real[k] = ((2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty)) * Math.pow(1 - k / n, 1.3);
  return ctx.createPeriodicWave(real, imag);
}

/** tanh saturation, normalised so +-1 maps to +-1. */
export function softCurve(drive: number, n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  const k = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(drive * x) / k;
  }
  return c;
}

/** The last stage before the speakers: exactly linear below -1.1 dBFS, then a smooth knee that never passes -0.13 dBFS. */
export function safetyCurve(n = 4097): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  const knee = 0.88;
  const ceil = 0.985;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee));
    c[i] = x < 0 ? -y : y;
  }
  return c;
}
