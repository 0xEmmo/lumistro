import { clamp, clamp01, mtof, rnd } from "./dsp";
import { ad, shape, type AudioEngine, type Spatial } from "./engine";

/*
 * One-shot cues (L6). Each claims a voice from the pool (priority: 0 decorative, 1 musical accent, 2 ambient event,
 * 3 key beat, 4 critical), builds its nodes, schedules its envelopes and lets the pool release it when done.
 * Noise sources loop from a random offset so no two hits sound alike.
 */

/** A noise source routed through a filter into a gain. Returns the pieces for the caller to shape. */
function noise(e: AudioEngine, buf: AudioBuffer, rate: number, type: BiquadFilterType, freq: number, q: number, dest: AudioNode) {
  const src = e.buffer(buf, true, rate);
  const f = e.filter(type, freq, q);
  const g = e.gain(0, dest);
  src.connect(f);
  f.connect(g);
  return { src, f, g };
}

/** Thumper beat: a saturated pitch drop for weight on small speakers, a sub tail, a wooden thock, a click, sand. */
export function thump(e: AudioEngine, strength = 1, where?: Spatial) {
  const c = e.cue(3, 1.2, e.sfx, where, 0.22);
  if (!c) return;
  const t = e.at();
  const s = clamp(strength, 0.2, 1.5);
  const o = e.osc("sine", 104);
  o.frequency.setValueAtTime(108, t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.17);
  const g = e.gain(0);
  const lp = e.filter("lowpass", 1500, 0.7, c.out);
  const sh = e.shaper(e.soft, lp);
  o.connect(g);
  g.connect(sh);
  ad(g.gain, t, 0.5 * s, 0.003, 0.5);
  c.play(o, t, t + 0.62);
  const sub = e.osc("sine", 43);
  const sg = e.gain(0, c.out);
  sub.connect(sg);
  ad(sg.gain, t + 0.01, 0.22 * s, 0.02, 0.9);
  c.play(sub, t, t + 1.0);
  const th = noise(e, e.brown, 1, "bandpass", 240, 1.3, c.out);
  ad(th.g.gain, t, 0.55 * s, 0.002, 0.16);
  c.play(th.src, t, t + 0.25, e.offset(e.brown));
  const ck = noise(e, e.white, 1, "highpass", 2600, 0.7, c.out);
  ad(ck.g.gain, t, 0.16 * s, 0.0008, 0.014);
  c.play(ck.src, t, t + 0.03, e.offset(e.white));
  const sd = noise(e, e.grains, 1.2, "bandpass", 4200, 0.8, c.out);
  ad(sd.g.gain, t + 0.015, 0.18 * s, 0.01, 0.55);
  c.play(sd.src, t + 0.015, t + 0.7, e.offset(e.grains));
}

/**
 * The worm breaks the surface: a sub-bass drop, a boom through a closing low-pass, a saturated crack, the roar of
 * displaced sand and debris raining down on both sides. `power` 0..1.2; far eruptions arrive late, dull and wet.
 */
export function erupt(e: AudioEngine, power: number, far: boolean, where?: Spatial) {
  const dist = far ? Math.max(where?.dist ?? 0, 0.7) : clamp01(where?.dist ?? 0);
  const c = e.cue(4, 8, e.sfx, { pan: where?.pan, dist }, far ? 0.75 : 0.35);
  if (!c) return;
  const t = e.at(far ? 0.7 : 0);
  const p = clamp(power, 0.05, 1.3) * 0.56;
  const o = e.osc("sine", 68);
  o.frequency.setValueAtTime(70, t);
  o.frequency.exponentialRampToValueAtTime(23, t + 3.2);
  const og = e.gain(0);
  const olp = e.filter("lowpass", 380, 0.7, c.out);
  const osh = e.shaper(e.soft, olp);
  o.connect(og);
  og.connect(osh);
  ad(og.gain, t, 1.15 * p, 0.03, 3.6);
  c.play(o, t, t + 3.8);
  const boom = noise(e, e.brown, 1, "lowpass", 2200, 0.6, c.out);
  boom.f.frequency.setValueAtTime(2200, t);
  boom.f.frequency.exponentialRampToValueAtTime(140, t + 1.8);
  ad(boom.g.gain, t, 1.5 * p, 0.012, 3.4);
  c.play(boom.src, t, t + 3.6, e.offset(e.brown));
  const crack = e.buffer(e.white, true);
  const cf = e.filter("bandpass", 850, 0.7);
  const cg = e.gain(0, c.out);
  const csh = e.shaper(e.hard, cg);
  crack.connect(cf);
  cf.connect(csh);
  ad(cg.gain, t, 0.5 * p, 0.003, 0.4);
  // The impact: a broadband slap that cuts through whatever was rumbling before.
  const imp = noise(e, e.white, 1, "lowpass", 7000, 0.5, c.out);
  ad(imp.g.gain, t, 0.9 * p, 0.002, 0.14);
  c.play(imp.src, t, t + 0.2, e.offset(e.white));
  c.play(crack, t, t + 0.5, e.offset(e.white));
  const roar = noise(e, e.brown, 0.7, "lowpass", 560, 0.9, c.out);
  roar.f.frequency.setValueAtTime(560, t);
  roar.f.frequency.exponentialRampToValueAtTime(95, t + 3.4);
  ad(roar.g.gain, t + 0.05, 1.1 * p, 0.25, 3.6);
  c.play(roar.src, t, t + 4.2, e.offset(e.brown));
  for (let i = 0; i < 2; i++) {
    const pan = e.panner(i ? 0.65 : -0.65, c.out);
    const d = noise(e, e.grains, i ? 1.08 : 0.92, "highpass", 1300, 0.6, pan);
    d.g.gain.setValueAtTime(0.0001, t + 0.25);
    d.g.gain.exponentialRampToValueAtTime(0.42 * p, t + 0.8);
    d.g.gain.exponentialRampToValueAtTime(0.0001, t + 6.5);
    c.play(d.src, t + 0.25, t + 6.6, e.offset(e.grains));
  }
  e.duck(far ? -3 : -7, t, 0.6, 2.5);
}

/** The dive: a smaller boom and a shorter fall of sand. */
export function dive(e: AudioEngine, far: boolean, where?: Spatial) {
  const dist = far ? Math.max(where?.dist ?? 0, 0.7) : clamp01(where?.dist ?? 0);
  const c = e.cue(3, 5, e.sfx, { pan: where?.pan, dist }, far ? 0.7 : 0.3);
  if (!c) return;
  const t = e.at(far ? 0.6 : 0);
  const o = e.osc("sine", 52);
  o.frequency.setValueAtTime(54, t);
  o.frequency.exponentialRampToValueAtTime(28, t + 1.6);
  const og = e.gain(0, c.out);
  o.connect(og);
  ad(og.gain, t, 0.28, 0.04, 2);
  c.play(o, t, t + 2.2);
  const boom = noise(e, e.brown, 0.85, "lowpass", 900, 0.7, c.out);
  boom.f.frequency.setValueAtTime(900, t);
  boom.f.frequency.exponentialRampToValueAtTime(110, t + 2);
  ad(boom.g.gain, t, 0.38, 0.08, 2.6);
  c.play(boom.src, t, t + 3, e.offset(e.brown));
  const d = noise(e, e.grains, 1, "highpass", 1500, 0.6, c.out);
  d.g.gain.setValueAtTime(0.0001, t + 0.2);
  d.g.gain.exponentialRampToValueAtTime(0.12, t + 0.6);
  d.g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
  c.play(d.src, t + 0.2, t + 4.4, e.offset(e.grains));
}

/** The swallow's eruption from right beneath the camera: the deepest drop, the boom, and a throat closing. */
export function swallowBoom(e: AudioEngine) {
  const c = e.cue(4, 6, e.sfx, undefined, 0.3);
  if (!c) return;
  const t = e.at();
  const o = e.osc("sine", 80);
  o.frequency.setValueAtTime(82, t);
  o.frequency.exponentialRampToValueAtTime(20, t + 3.6);
  const og = e.gain(0);
  const olp = e.filter("lowpass", 420, 0.7, c.out);
  const osh = e.shaper(e.soft, olp);
  o.connect(og);
  og.connect(osh);
  ad(og.gain, t, 0.7, 0.02, 4);
  c.play(o, t, t + 4.2);
  const boom = noise(e, e.brown, 1, "lowpass", 2600, 0.6, c.out);
  boom.f.frequency.setValueAtTime(2600, t);
  boom.f.frequency.exponentialRampToValueAtTime(120, t + 2.2);
  ad(boom.g.gain, t, 0.9, 0.01, 3.6);
  c.play(boom.src, t, t + 4, e.offset(e.brown));
  const throat = noise(e, e.brown, 0.8, "bandpass", 300, 5, c.out);
  throat.f.frequency.setValueAtTime(320, t + 0.4);
  throat.f.frequency.exponentialRampToValueAtTime(85, t + 3.2);
  ad(throat.g.gain, t + 0.3, 1.35, 0.4, 2.8);
  c.play(throat.src, t + 0.3, t + 4, e.offset(e.brown));
  e.duck(-9, t, 0.8, 2);
}

/** Emerging into the light: a rising breath of noise that opens into a spray of glitter and a soft low bloom. */
export function bloom(e: AudioEngine) {
  const c = e.cue(2, 5, e.sfx, undefined, 0.6);
  if (!c) return;
  const t = e.at();
  const r = noise(e, e.pink, 1, "bandpass", 400, 1.4, c.out);
  r.f.frequency.setValueAtTime(380, t);
  r.f.frequency.exponentialRampToValueAtTime(7000, t + 1.3);
  r.g.gain.setValueAtTime(0.0001, t);
  r.g.gain.exponentialRampToValueAtTime(0.22, t + 1.25);
  r.g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
  c.play(r.src, t, t + 2.5, e.offset(e.pink));
  const sp = noise(e, e.sparkle, 1, "highpass", 1800, 0.6, c.out);
  sp.g.gain.setValueAtTime(0.0001, t + 1);
  sp.g.gain.exponentialRampToValueAtTime(0.32, t + 1.35);
  sp.g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
  c.play(sp.src, t + 1, t + 4.8, e.offset(e.sparkle));
  const o = e.osc("sine", 55);
  const og = e.gain(0, c.out);
  o.connect(og);
  ad(og.gain, t + 1.2, 0.3, 0.3, 2.2);
  c.play(o, t + 1.2, t + 3.8);
}

/** Tension rising into a hit: band-passed noise sweeping up with a climbing tone underneath. */
export function riser(e: AudioEngine, dur: number, level: number, where?: Spatial) {
  const c = e.cue(2, dur + 0.5, e.sfx, where, 0.4);
  if (!c) return;
  const t = e.at();
  const r = noise(e, e.pink, 1, "bandpass", 240, 2.2, c.out);
  r.f.frequency.setValueAtTime(240, t);
  r.f.frequency.exponentialRampToValueAtTime(3200, t + dur);
  r.g.gain.setValueAtTime(0.0001, t);
  r.g.gain.exponentialRampToValueAtTime(0.28 * level, t + dur);
  r.g.gain.setTargetAtTime(0, t + dur, 0.06);
  c.play(r.src, t, t + dur + 0.4, e.offset(e.pink));
  const o = e.osc("sawtooth", 98);
  o.frequency.setValueAtTime(98, t);
  o.frequency.exponentialRampToValueAtTime(196, t + dur);
  const lp = e.filter("lowpass", 600, 1.5, undefined);
  const og = e.gain(0, c.out);
  o.connect(lp);
  lp.connect(og);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.05 * level, t + dur);
  og.gain.setTargetAtTime(0, t + dur, 0.05);
  c.play(o, t, t + dur + 0.3);
}

/** Air moving: band-passed noise sweeping between two frequencies, swelling and fading. */
export function whoosh(e: AudioEngine, dur: number, from: number, to: number, level: number, where?: Spatial, prio = 2) {
  const c = e.cue(prio, dur + 0.3, e.sfx, where, 0.35);
  if (!c) return;
  const t = e.at();
  const w = noise(e, e.pink, 1, "bandpass", from, 1.1, c.out);
  w.f.frequency.setValueAtTime(from, t);
  w.f.frequency.exponentialRampToValueAtTime(to, t + dur);
  shape(w.g.gain, t, dur, (x) => level * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 1.6));
  c.play(w.src, t, t + dur + 0.05, e.offset(e.pink));
}

/** Static lightning inside the storm: a crackle, an electric snap, then thunder rolling in. */
export function lightning(e: AudioEngine, intensity: number, where?: Spatial) {
  const i = clamp(intensity, 0.1, 1);
  const c = e.cue(3, 4.2, e.sfx, where ?? { pan: rnd(e.rng, -0.8, 0.8) }, 0.45);
  if (!c) return;
  const t = e.at();
  const len = 0.18 + 0.45 * i;
  const cr = noise(e, e.crackle, rnd(e.rng, 0.9, 1.2), "highpass", 1700, 0.6, c.out);
  shape(cr.g.gain, t, len, (x) => 0.72 * i * Math.pow(1 - x, 1.4) * (x < 0.05 ? x / 0.05 : 1));
  c.play(cr.src, t, t + len + 0.02, e.offset(e.crackle));
  const z = e.osc("sine", 2600);
  z.frequency.setValueAtTime(2600, t);
  z.frequency.exponentialRampToValueAtTime(160, t + 0.09);
  const zg = e.gain(0);
  const zsh = e.shaper(e.hard, c.out);
  z.connect(zg);
  zg.connect(zsh);
  ad(zg.gain, t, 0.22 * i, 0.001, 0.1);
  c.play(z, t, t + 0.14);
  const cr2 = noise(e, e.white, 1, "bandpass", 1300, 0.8, c.out);
  ad(cr2.g.gain, t, 0.5 * i, 0.001, 0.07);
  c.play(cr2.src, t, t + 0.1, e.offset(e.white));
  const td = t + 0.12 + rnd(e.rng, 0, 0.35) * (1.2 - i);
  const th = noise(e, e.brown, 0.75, "lowpass", 260, 0.8, c.out);
  th.f.frequency.setValueAtTime(420, td);
  th.f.frequency.exponentialRampToValueAtTime(120, td + 2.6);
  th.g.gain.setValueAtTime(0.0001, td);
  th.g.gain.exponentialRampToValueAtTime(0.75 * i, td + 0.08);
  th.g.gain.setTargetAtTime(0.0001, td + 0.2, 0.9);
  c.play(th.src, td, td + 3.8, e.offset(e.brown));
}

/**
 * The dragonfly craft crossing the sun: a buzz and chopped air amplitude-modulated by two wing pairs beating at
 * slightly different rates, with Doppler and a pan across the sky.
 */
export function aircraft(e: AudioEngine, dur: number, where?: Spatial) {
  const D = clamp(dur, 4, 16);
  const c = e.cue(2, D + 0.5, e.sfx, { dist: where?.dist ?? 0.25 }, 0.3);
  if (!c) return;
  const t = e.at();
  const from = where?.pan !== undefined ? clamp(where.pan, -1, 1) : -0.85;
  const pan = e.panner(from, c.out);
  shape(pan.pan, t, D, (x) => from + (-from * 2 || 1.7) * x);
  const env = e.gain(0, pan);
  shape(env.gain, t, D, (x) => Math.pow(Math.sin(Math.PI * x), 2.2));
  const tone = e.filter("lowpass", 900, 1.2, env);
  shape(tone.frequency, t, D, (x) => 600 + 1200 * Math.sin(Math.PI * x));
  const am1 = e.gain(0.5, tone);
  const am2 = e.gain(0.7, am1);
  const doppler = (x: number) => 1.05 - 0.1 / (1 + Math.exp(-(x - 0.5) * 9));
  const l1 = e.ctx.createOscillator();
  const l2 = e.ctx.createOscillator();
  const d1 = e.gain(0.5);
  const d2 = e.gain(0.3);
  l1.connect(d1);
  d1.connect(am1.gain);
  l2.connect(d2);
  d2.connect(am2.gain);
  shape(l1.frequency, t, D, (x) => 21 * doppler(x));
  shape(l2.frequency, t, D, (x) => 23.6 * doppler(x));
  const buzz = e.osc("sawtooth", 96);
  const hum = e.osc(e.pulseWave, 48);
  shape(buzz.frequency, t, D, (x) => 96 * doppler(x));
  shape(hum.frequency, t, D, (x) => 48 * doppler(x));
  const bg = e.gain(0.3, am2);
  const hg = e.gain(0.34, am2);
  buzz.connect(bg);
  hum.connect(hg);
  const air = noise(e, e.pink, 1, "bandpass", 900, 0.9, am2);
  air.g.gain.value = 1;
  c.play(l1, t, t + D);
  c.play(l2, t, t + D);
  c.play(buzz, t, t + D);
  c.play(hum, t, t + D);
  c.play(air.src, t, t + D, e.offset(e.pink));
}

/** A worm the size of a mountain range crossing the horizon: a slow rumble, a deep groan and a dust trail. */
export function colossus(e: AudioEngine, dur: number, where?: Spatial) {
  const D = clamp(dur, 10, 40);
  const c = e.cue(2, D + 1, e.sfx, { dist: Math.max(0.55, where?.dist ?? 0.6) }, 0.75);
  if (!c) return;
  const t = e.at();
  const from = where?.pan !== undefined ? clamp(where.pan, -1, 1) : -0.7;
  const pan = e.panner(from, c.out);
  shape(pan.pan, t, D, (x) => from + (-from * 2 || 1.4) * x);
  const env = e.gain(0, pan);
  shape(env.gain, t, D, (x) => Math.pow(Math.sin(Math.PI * Math.pow(x, 0.85)), 1.5));
  const r = noise(e, e.brown, 0.6, "lowpass", 110, 0.7, env);
  r.g.gain.value = 0.8;
  c.play(r.src, t, t + D, e.offset(e.brown));
  // The groan: two low saws beating, falling a tone over the pass.
  const g1 = e.osc("sawtooth", 27.5);
  const g2 = e.osc("sawtooth", 27.9);
  shape(g1.frequency, t, D, (x) => 27.5 * Math.pow(2, (-2 * x) / 12));
  shape(g2.frequency, t, D, (x) => 27.9 * Math.pow(2, (-2 * x) / 12));
  const glp = e.filter("lowpass", 170, 1.2);
  const gg = e.gain(0.18, env);
  g1.connect(glp);
  g2.connect(glp);
  glp.connect(gg);
  c.play(g1, t, t + D);
  c.play(g2, t, t + D);
  // Dust trail, lagging behind.
  const dust = noise(e, e.grains, 0.7, "bandpass", 1400, 0.6, c.out);
  shape(dust.g.gain, t, D, (x) => 0.06 * Math.pow(Math.sin(Math.PI * clamp01((x - 0.2) / 0.8)), 2));
  c.play(dust.src, t, t + D, e.offset(e.grains));
}

/** The spice geyser: a huge whoosh up and over, a soft sub, and a spray of glitter. */
export function eruption(e: AudioEngine, where?: Spatial) {
  const c = e.cue(3, 8, e.sfx, where, 0.55);
  if (!c) return;
  const t = e.at();
  const w = noise(e, e.pink, 1, "bandpass", 180, 1.4, c.out);
  w.f.frequency.setValueAtTime(180, t);
  w.f.frequency.exponentialRampToValueAtTime(3600, t + 1.6);
  w.f.frequency.exponentialRampToValueAtTime(1100, t + 5);
  w.g.gain.setValueAtTime(0.0001, t);
  w.g.gain.exponentialRampToValueAtTime(0.55, t + 1.2);
  w.g.gain.exponentialRampToValueAtTime(0.12, t + 4);
  w.g.gain.exponentialRampToValueAtTime(0.0001, t + 6.5);
  c.play(w.src, t, t + 6.6, e.offset(e.pink));
  const o = e.osc("sine", 55);
  o.frequency.setValueAtTime(58, t);
  o.frequency.exponentialRampToValueAtTime(30, t + 1.6);
  const og = e.gain(0, c.out);
  o.connect(og);
  ad(og.gain, t, 0.6, 0.06, 1.8);
  c.play(o, t, t + 2);
  for (let i = 0; i < 2; i++) {
    const p = e.panner(i ? 0.5 : -0.5, c.out);
    const s = noise(e, e.sparkle, i ? 1.12 : 1, "highpass", 1500, 0.6, p);
    s.g.gain.setValueAtTime(0.0001, t + 0.5);
    s.g.gain.exponentialRampToValueAtTime(0.5, t + 1.3);
    s.g.gain.exponentialRampToValueAtTime(0.0001, t + 7.5);
    c.play(s.src, t + 0.5, t + 7.6, e.offset(e.sparkle));
  }
}

/** A monolith rising past: a struck stone, inharmonic partials with long decays, low in the chord. */
export function stone(e: AudioEngine, midi: number, where?: Spatial) {
  const c = e.cue(1, 7, e.sfx, where, 0.6);
  if (!c) return;
  const t = e.at();
  const f = mtof(midi);
  const partials: readonly (readonly [number, number, number])[] = [
    [1, 0.2, 6],
    [2.01, 0.1, 4.2],
    [2.76, 0.08, 3],
    [4.07, 0.05, 2],
    [5.4, 0.03, 1.4],
  ];
  for (const [ratio, amp, dec] of partials) {
    const o = e.osc("sine", f * ratio);
    const g = e.gain(0, c.out);
    o.connect(g);
    ad(g.gain, t, amp, 0.003, dec);
    c.play(o, t, t + dec + 0.1);
  }
  const k = noise(e, e.brown, 1, "bandpass", 300, 1.2, c.out);
  ad(k.g.gain, t, 0.5, 0.002, 0.12);
  c.play(k.src, t, t + 0.2, e.offset(e.brown));
}

/** Entering spice vision: a reversed swell that sucks the air in, landing on a soft low pulse. */
export function tranceIn(e: AudioEngine) {
  const c = e.cue(2, 2.5, e.overlay, undefined, 0.8);
  if (!c) return;
  const t = e.at();
  const r = noise(e, e.pink, 1, "bandpass", 3200, 1.2, c.out);
  r.f.frequency.setValueAtTime(5200, t);
  r.f.frequency.exponentialRampToValueAtTime(700, t + 0.6);
  r.g.gain.setValueAtTime(0.0001, t);
  r.g.gain.exponentialRampToValueAtTime(0.14, t + 0.58);
  r.g.gain.setTargetAtTime(0.0001, t + 0.6, 0.05);
  c.play(r.src, t, t + 1, e.offset(e.pink));
  const o = e.osc("sine", 49);
  const og = e.gain(0, c.out);
  o.connect(og);
  ad(og.gain, t + 0.58, 0.35, 0.04, 1.4);
  c.play(o, t + 0.55, t + 2.2);
}

/** Leaving spice vision: one long breath out. */
export function tranceOut(e: AudioEngine) {
  const c = e.cue(2, 2, e.overlay, undefined, 0.6);
  if (!c) return;
  const t = e.at();
  const r = noise(e, e.pink, 1, "bandpass", 900, 1, c.out);
  r.f.frequency.setValueAtTime(900, t);
  r.f.frequency.exponentialRampToValueAtTime(3800, t + 1.2);
  r.g.gain.setValueAtTime(0.0001, t);
  r.g.gain.exponentialRampToValueAtTime(0.14, t + 0.12);
  r.g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  c.play(r.src, t, t + 1.5, e.offset(e.pink));
}

/** The hunt reaches the pointer: a sharp crack of static and a hit from below, just before the eruption. */
export function caught(e: AudioEngine, where?: Spatial) {
  const c = e.cue(4, 2, e.sfx, where, 0.4);
  if (!c) return;
  const t = e.at();
  const cr = noise(e, e.crackle, 1, "highpass", 1200, 0.6, c.out);
  shape(cr.g.gain, t, 0.35, (x) => 0.7 * Math.pow(1 - x, 2));
  c.play(cr.src, t, t + 0.4, e.offset(e.crackle));
  const o = e.osc("sine", 90);
  o.frequency.setValueAtTime(95, t);
  o.frequency.exponentialRampToValueAtTime(36, t + 0.4);
  const og = e.gain(0);
  const sh = e.shaper(e.soft, c.out);
  o.connect(og);
  og.connect(sh);
  ad(og.gain, t, 0.55, 0.004, 0.9);
  c.play(o, t, t + 1.1);
}

/** The hunt loses you: the rumble sinks away with a falling, muffled groan. */
export function sink(e: AudioEngine, where?: Spatial) {
  const c = e.cue(1, 3.5, e.sfx, where, 0.4);
  if (!c) return;
  const t = e.at();
  const r = noise(e, e.brown, 0.8, "lowpass", 260, 1.1, c.out);
  r.f.frequency.setValueAtTime(260, t);
  r.f.frequency.exponentialRampToValueAtTime(50, t + 2.8);
  r.g.gain.setValueAtTime(0.55, t);
  r.g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
  c.play(r.src, t, t + 3.1, e.offset(e.brown));
}

/** The ground giving way under the camera: a soft low thud and sand pouring into the hollow. */
export function slump(e: AudioEngine) {
  const c = e.cue(2, 3.5, e.sfx, undefined, 0.3);
  if (!c) return;
  const t = e.at();
  const o = e.osc("sine", 48);
  o.frequency.setValueAtTime(52, t);
  o.frequency.exponentialRampToValueAtTime(33, t + 0.6);
  const og = e.gain(0, c.out);
  o.connect(og);
  ad(og.gain, t, 0.55, 0.05, 1.1);
  c.play(o, t, t + 1.3);
  const pour = noise(e, e.grains, 0.75, "bandpass", 900, 0.7, c.out);
  pour.g.gain.setValueAtTime(0.0001, t);
  pour.g.gain.exponentialRampToValueAtTime(0.3, t + 0.5);
  pour.g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
  c.play(pour.src, t, t + 3.3, e.offset(e.grains));
}
