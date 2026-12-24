import { Drift, clamp, clamp01, elerp, mtof } from "./dsp";
import { P, type AudioEngine } from "./engine";
import { Layer, releaser } from "./bed";

/*
 * Ambience (L6): wind and gusts, the storm, the worm's rumble under the sand, the ride, the swallow's hum and the
 * glitter textures. Every layer runs only while audible.
 */

/* ------------------------------------------------------------------- wind */

export class Wind extends Layer {
  private srcs: AudioBufferSourceNode[] = [];
  private bands: BiquadFilterNode[] = [];
  private bandP: P[] = [];
  private gainP: P[] = [];
  private whistleF: P | null = null;
  private whistleG: P | null = null;
  private hissG: P | null = null;
  private whistlePan: StereoPannerNode | null = null;
  private readonly drifts: Drift[];
  private readonly whistleDrift: Drift;
  private readonly panDrift: Drift;
  private gustLevel = 0;
  private gustTarget = 0;

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
    this.drifts = [new Drift(eng.rng, 0, 0.22, 0.4), new Drift(eng.rng, 0, 0.22, 0.4), new Drift(eng.rng, 0, 0.1, 0.35)];
    this.whistleDrift = new Drift(eng.rng, 0, 0.3, 0.5);
    this.panDrift = new Drift(eng.rng, 0, 0.15, 0.4);
  }

  /** A gust, strength 0..1 (scene gusts, natural gusts, the storm front). */
  gust(strength: number) {
    this.gustTarget = Math.max(this.gustTarget, clamp01(strength));
  }

  protected build(t: number) {
    const e = this.eng;
    const nodes: AudioNode[] = [];
    for (let i = 0; i < 2; i++) {
      const src = e.buffer(e.brown, true, i ? 1.07 : 0.94);
      const bp = e.filter("bandpass", 420, 0.9);
      const g = e.gain(0);
      const pan = e.panner(i ? 0.6 : -0.6, this.dest);
      src.connect(bp);
      bp.connect(g);
      g.connect(pan);
      this.srcs.push(src);
      this.bands.push(bp);
      this.bandP.push(new P(bp.frequency, 0.01, true));
      this.gainP.push(new P(g.gain, 0.0005));
      nodes.push(src, bp, g, pan);
    }
    const ws = e.buffer(e.pink, true);
    const wf = e.filter("bandpass", 1400, 9);
    const wg = e.gain(0);
    const wp = e.panner(0, this.dest);
    const wsend = e.gain(0.4, e.send);
    ws.connect(wf);
    wf.connect(wg);
    wg.connect(wp);
    wp.connect(wsend);
    this.whistleF = new P(wf.frequency, 0.01, true);
    this.whistleG = new P(wg.gain, 0.0005);
    this.whistlePan = wp;
    const hs = e.buffer(e.white, true);
    const hf = e.filter("highpass", 5200, 0.6);
    const hg = e.gain(0, this.dest);
    hs.connect(hf);
    hf.connect(hg);
    this.hissG = new P(hg.gain, 0.0005);
    this.srcs.push(ws, hs);
    nodes.push(ws, wf, wg, wp, wsend, hs, hf, hg);
    e.startLoop(this.srcs[0], t, e.offset(e.brown), releaser(nodes));
    for (let i = 1; i < this.srcs.length; i++) e.startLoop(this.srcs[i], t, e.offset(this.srcs[i].buffer!));
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.bands = [];
    this.bandP = [];
    this.gainP = [];
    this.whistleF = this.whistleG = this.hissG = null;
    this.whistlePan = null;
  }

  /** level 0..1, tone 0 (low, soft) .. 1 (high, airy). */
  update(now: number, dt: number, level: number, tone: number) {
    // Gusts: fast rise, slow fall.
    this.gustTarget *= Math.exp(-dt / 1.6);
    const k = this.gustTarget > this.gustLevel ? 1 - Math.exp(-dt / 0.35) : 1 - Math.exp(-dt / 1.2);
    this.gustLevel += (this.gustTarget - this.gustLevel) * k;
    const gust = this.gustLevel;
    if (!this.alive(level + gust * 0.5, now, dt)) return;
    const slow = this.drifts[2].step(dt);
    for (let i = 0; i < this.gainP.length; i++) {
      const d = this.drifts[i].step(dt);
      const lv = level * clamp(0.72 + 0.3 * d + 0.15 * slow, 0.2, 1.3) + gust * 0.7;
      this.gainP[i].to(lv * 0.39, now, 0.45);
      const fc = elerp(240, 950, clamp01(tone)) * Math.pow(2, 0.45 * d + 0.9 * gust);
      this.bandP[i].to(clamp(fc, 120, 3200), now, 0.5);
    }
    const wd = this.whistleDrift.step(dt);
    this.whistleF?.to(clamp(elerp(950, 2300, clamp01(tone)) * Math.pow(2, 0.35 * wd + 0.5 * gust), 500, 5000), now, 0.6);
    this.whistleG?.to(level * (0.035 + 0.28 * gust * gust) * (0.4 + 0.6 * tone), now, 0.5);
    this.hissG?.to((level * 0.015 + gust * 0.075) * (0.5 + tone), now, 0.4);
    if (this.whistlePan) this.whistlePan.pan.setTargetAtTime(clamp(this.panDrift.step(dt), -0.8, 0.8), now, 0.8);
  }
}

/* ------------------------------------------------------------------ storm */

/** The sandstorm: roar, two howls, flying grit and a sub, scaled by storm intensity 0..1. */
export class Storm extends Layer {
  private srcs: AudioBufferSourceNode[] = [];
  private roarF: P[] = [];
  private roarG: P[] = [];
  private howlF: P[] = [];
  private howlG: P[] = [];
  private gritG: P | null = null;
  private subG: P | null = null;
  private readonly drifts: Drift[] = [];

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
    for (let i = 0; i < 5; i++) this.drifts.push(new Drift(eng.rng, 0, 0.5, 0.7));
  }

  protected build(t: number) {
    const e = this.eng;
    const nodes: AudioNode[] = [];
    const add = (buf: AudioBuffer, rate: number, type: BiquadFilterType, f: number, q: number, pan: number) => {
      const s = e.buffer(buf, true, rate);
      const fl = e.filter(type, f, q);
      const g = e.gain(0);
      const p = e.panner(pan, this.dest);
      s.connect(fl);
      fl.connect(g);
      g.connect(p);
      this.srcs.push(s);
      nodes.push(s, fl, g, p);
      return { fl, g };
    };
    for (let i = 0; i < 2; i++) {
      const r = add(e.brown, i ? 1.05 : 0.95, "lowpass", 500, 0.5, i ? 0.7 : -0.7);
      this.roarF.push(new P(r.fl.frequency, 0.02, true));
      this.roarG.push(new P(r.g.gain, 0.0005));
    }
    const h1 = add(e.pink, 1, "bandpass", 420, 3.5, -0.3);
    const h2 = add(e.pink, 1.1, "bandpass", 1200, 7, 0.4);
    this.howlF.push(new P(h1.fl.frequency, 0.01, true), new P(h2.fl.frequency, 0.01, true));
    this.howlG.push(new P(h1.g.gain, 0.0005), new P(h2.g.gain, 0.0005));
    const grit = add(e.grains, 1.3, "highpass", 3400, 0.6, 0);
    this.gritG = new P(grit.g.gain, 0.0005);
    const sub = add(e.brown, 0.6, "lowpass", 70, 0.7, 0);
    this.subG = new P(sub.g.gain, 0.0005);
    e.startLoop(this.srcs[0], t, e.offset(e.brown), releaser(nodes));
    for (let i = 1; i < this.srcs.length; i++) e.startLoop(this.srcs[i], t, e.offset(this.srcs[i].buffer!));
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.roarF = [];
    this.roarG = [];
    this.howlF = [];
    this.howlG = [];
    this.gritG = this.subG = null;
  }

  update(now: number, dt: number, level: number) {
    if (!this.alive(level, now, dt)) return;
    const s = clamp01(level);
    const d = this.drifts;
    for (let i = 0; i < this.roarG.length; i++) {
      const di = d[i].step(dt);
      this.roarG[i].to(s * s * 0.5 * clamp(0.85 + 0.25 * di, 0.4, 1.3), now, 0.25);
      this.roarF[i].to(clamp((300 + 1100 * s) * Math.pow(2, 0.4 * di), 120, 4000), now, 0.3);
    }
    const h = d[2].step(dt);
    this.howlF[0].to(clamp(elerp(260, 700, clamp01(0.5 + 0.5 * h)), 150, 1500), now, 0.5);
    this.howlF[1].to(clamp(elerp(850, 1900, clamp01(0.5 - 0.5 * h)), 500, 3000), now, 0.5);
    this.howlG[0].to(s * 0.42 * clamp(0.6 + 0.5 * h, 0.1, 1.2), now, 0.4);
    this.howlG[1].to(s * s * 0.22 * clamp(0.6 - 0.5 * h, 0.1, 1.2), now, 0.4);
    const g = d[3].step(dt);
    this.gritG?.to(s * 0.4 * clamp(0.7 + 0.6 * g, 0.1, 1.5), now, 0.08);
    this.subG?.to(s * 0.55, now, 0.5);
  }
}

/* ----------------------------------------------------------------- rumble */

/** The worm under the sand: low noise, a sub tone, grinding grains and a slow tremor. */
export class Rumble extends Layer {
  private srcs: AudioScheduledSourceNode[] = [];
  private noiseG: P | null = null;
  private noiseF: P | null = null;
  private subG: P | null = null;
  private subF: P | null = null;
  private grindG: P | null = null;
  private pan: StereoPannerNode | null = null;
  private lfo: OscillatorNode | null = null;

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
  }

  protected build(t: number) {
    const e = this.eng;
    const pan = e.panner(0, this.dest);
    const trem = e.gain(1, pan);
    const lfo = e.ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const depth = e.gain(0.28);
    lfo.connect(depth);
    depth.connect(trem.gain);
    const n = e.buffer(e.brown, true);
    const nf = e.filter("lowpass", 120, 0.9);
    const ng = e.gain(0, trem);
    n.connect(nf);
    nf.connect(ng);
    const sub = e.osc("sine", 34);
    const sg = e.gain(0, trem);
    const sh = e.shaper(e.soft, sg);
    const pre = e.gain(1.4, sh);
    sub.connect(pre);
    const gr = e.buffer(e.grains, true, 0.42);
    const gf = e.filter("bandpass", 330, 0.9);
    const gg = e.gain(0, trem);
    gr.connect(gf);
    gf.connect(gg);
    const nodes: AudioNode[] = [pan, trem, lfo, depth, n, nf, ng, sub, sg, sh, pre, gr, gf, gg];
    e.startLoop(n, t, e.offset(e.brown), releaser(nodes));
    e.startLoop(sub, t);
    e.startLoop(gr, t, e.offset(e.grains));
    e.startLoop(lfo, t);
    this.srcs = [n, sub, gr, lfo];
    this.noiseG = new P(ng.gain, 0.0005);
    this.noiseF = new P(nf.frequency, 0.02, true);
    this.subG = new P(sg.gain, 0.0005);
    this.subF = new P(sub.frequency, 0.01, true);
    this.grindG = new P(gg.gain, 0.0005);
    this.pan = pan;
    this.lfo = lfo;
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.noiseG = this.noiseF = this.subG = this.subF = this.grindG = null;
    this.pan = null;
    this.lfo = null;
  }

  /** level 0..1, cut (Hz) of the noise, grind 0..1, pan -1..1. */
  update(now: number, dt: number, level: number, cut: number, grind: number, pan: number) {
    if (!this.alive(level, now, dt)) return;
    const l = clamp01(level);
    this.noiseG?.to(l * 0.7, now, 0.2);
    this.noiseF?.to(clamp(cut, 40, 2000), now, 0.25);
    this.subG?.to(l * l * 0.25, now, 0.25);
    this.subF?.to(28 + 22 * l, now, 0.6);
    this.grindG?.to(l * grind * 0.35, now, 0.25);
    this.pan?.pan.setTargetAtTime(clamp(pan, -0.8, 0.8), now, 0.5);
    this.lfo?.frequency.setTargetAtTime(4 + 6 * l, now, 0.5);
  }
}

/* ------------------------------------------------------------------- ride */

/** Riding the worm: body rumble, sand rushing past the bow, and air, all tracking speed. */
export class Ride extends Layer {
  private srcs: AudioBufferSourceNode[] = [];
  private rumbleG: P | null = null;
  private rumbleF: P | null = null;
  private rushG: P[] = [];
  private rushF: P[] = [];
  private rushRate: AudioParam[] = [];
  private airG: P | null = null;
  private airF: P | null = null;

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
  }

  protected build(t: number) {
    const e = this.eng;
    const nodes: AudioNode[] = [];
    const r = e.buffer(e.brown, true, 0.8);
    const rf = e.filter("lowpass", 120, 0.8);
    const rg = e.gain(0, this.dest);
    r.connect(rf);
    rf.connect(rg);
    nodes.push(r, rf, rg);
    this.srcs.push(r);
    this.rumbleG = new P(rg.gain, 0.0005);
    this.rumbleF = new P(rf.frequency, 0.02, true);
    for (let i = 0; i < 2; i++) {
      const s = e.buffer(e.grains, true, i ? 1.1 : 0.9);
      const f = e.filter("bandpass", 1200, 0.7);
      const g = e.gain(0);
      const p = e.panner(i ? 0.55 : -0.55, this.dest);
      s.connect(f);
      f.connect(g);
      g.connect(p);
      nodes.push(s, f, g, p);
      this.srcs.push(s);
      this.rushG.push(new P(g.gain, 0.0005));
      this.rushF.push(new P(f.frequency, 0.02, true));
      this.rushRate.push(s.playbackRate);
    }
    const a = e.buffer(e.pink, true);
    const af = e.filter("bandpass", 1400, 0.5);
    const ag = e.gain(0, this.dest);
    a.connect(af);
    af.connect(ag);
    nodes.push(a, af, ag);
    this.srcs.push(a);
    this.airG = new P(ag.gain, 0.0005);
    this.airF = new P(af.frequency, 0.02, true);
    e.startLoop(this.srcs[0], t, e.offset(e.brown), releaser(nodes));
    for (let i = 1; i < this.srcs.length; i++) e.startLoop(this.srcs[i], t, e.offset(this.srcs[i].buffer!));
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.rumbleG = this.rumbleF = this.airG = this.airF = null;
    this.rushG = [];
    this.rushF = [];
    this.rushRate = [];
  }

  /** level 0..1 (in the ride or not), speed 0..1. */
  update(now: number, dt: number, level: number, speed: number) {
    if (!this.alive(level, now, dt)) return;
    const s = clamp01(speed);
    this.rumbleG?.to(level * (0.3 + 0.55 * s), now, 0.3);
    this.rumbleF?.to(70 + 260 * s, now, 0.3);
    for (let i = 0; i < this.rushG.length; i++) {
      this.rushG[i].to(level * (0.05 + 0.32 * s), now, 0.25);
      this.rushF[i].to(elerp(650, 2800, s) * (i ? 1.15 : 0.9), now, 0.3);
      this.rushRate[i].setTargetAtTime((0.8 + 0.6 * s) * (i ? 1.1 : 0.9), now, 0.3);
    }
    this.airG?.to(level * (0.03 + 0.3 * s * s), now, 0.3);
    this.airF?.to(elerp(900, 2600, s), now, 0.3);
  }
}

/* -------------------------------------------------------------------- hum */

/** The swallow's dark hum: a low, throat-like drone whose pitch follows the scroll down. */
export class Hum extends Layer {
  private srcs: OscillatorNode[] = [];
  private gainP: P | null = null;
  private cutP: P | null = null;

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
  }

  protected build(t: number) {
    const e = this.eng;
    const g = e.gain(0, this.dest);
    const send = e.gain(0.35, e.send);
    g.connect(send);
    const throat = e.filter("peaking", 380, 1.6, g);
    throat.gain.value = 9;
    const lp = e.filter("lowpass", 300, 0.8, throat);
    const a = e.osc("sawtooth", 73, -9);
    const b = e.osc("sawtooth", 73, 8);
    const c = e.osc("sine", 36.7);
    const cg = e.gain(1.6, lp);
    a.connect(lp);
    b.connect(lp);
    c.connect(cg);
    e.startLoop(a, t, undefined, releaser([g, send, throat, lp, a, b, c, cg]));
    e.startLoop(b, t);
    e.startLoop(c, t);
    this.srcs = [a, b, c];
    this.gainP = new P(g.gain, 0.0005);
    this.cutP = new P(lp.frequency, 0.02, true);
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.gainP = this.cutP = null;
  }

  update(now: number, dt: number, level: number, midi: number, cut: number) {
    if (!this.alive(level, now, dt)) return;
    const f = mtof(midi);
    if (this.srcs.length) {
      this.srcs[0].frequency.setTargetAtTime(f, now, 0.15);
      this.srcs[1].frequency.setTargetAtTime(f, now, 0.15);
      this.srcs[2].frequency.setTargetAtTime(f / 2, now, 0.15);
    }
    this.gainP?.to(level * 0.16, now, 0.2);
    this.cutP?.to(clamp(cut, 60, 4000), now, 0.2);
  }
}

/* ---------------------------------------------------------------- texture */

/** A looping texture (glitter, stretched shimmer): buffer voices at different rates through one filter. */
export class Texture extends Layer {
  private srcs: AudioBufferSourceNode[] = [];
  private gainP: P | null = null;
  private rateParams: AudioParam[] = [];

  constructor(
    eng: AudioEngine,
    private readonly buf: AudioBuffer,
    private readonly dest: AudioNode,
    private readonly opts: { rates: readonly number[]; type: BiquadFilterType; freq: number; q: number; wet: number; gain: number },
  ) {
    super(eng);
  }

  protected build(t: number) {
    const e = this.eng;
    const g = e.gain(0, this.dest);
    const send = e.gain(this.opts.wet, e.send);
    g.connect(send);
    const f = e.filter(this.opts.type, this.opts.freq, this.opts.q, g);
    const nodes: AudioNode[] = [g, send, f];
    for (const r of this.opts.rates) {
      const s = e.buffer(this.buf, true, r);
      s.connect(f);
      nodes.push(s);
      this.srcs.push(s);
      this.rateParams.push(s.playbackRate);
    }
    e.startLoop(this.srcs[0], t, e.offset(this.buf), releaser(nodes));
    for (let i = 1; i < this.srcs.length; i++) e.startLoop(this.srcs[i], t, e.offset(this.buf));
    this.gainP = new P(g.gain, 0.0005);
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.rateParams = [];
    this.gainP = null;
  }

  update(now: number, dt: number, level: number, rate = 1, tau = 0.4) {
    if (!this.alive(level, now, dt)) return;
    this.gainP?.to(level * this.opts.gain, now, tau);
    for (let i = 0; i < this.rateParams.length; i++) this.rateParams[i].setTargetAtTime(this.opts.rates[i] * rate, now, 0.3);
  }
}

/** Spice vision's held tones: three high sines that beat slowly against each other. */
export class TrancePad extends Layer {
  private oscs: OscillatorNode[] = [];
  private gainP: P | null = null;
  private notes: number[] = [86, 93, 98];

  constructor(
    eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {
    super(eng);
  }

  setNotes(notes: readonly number[], t: number, tau: number) {
    for (let i = 0; i < 3; i++) {
      this.notes[i] = notes[i % notes.length];
      if (this.oscs[i]) this.oscs[i].frequency.setTargetAtTime(mtof(this.notes[i]), t, tau);
    }
  }

  protected build(t: number) {
    const e = this.eng;
    const g = e.gain(0, this.dest);
    const send = e.gain(1.1, e.send);
    g.connect(send);
    const nodes: AudioNode[] = [g, send];
    for (let i = 0; i < 3; i++) {
      const o = e.osc(i === 1 ? "triangle" : "sine", mtof(this.notes[i]), (i - 1) * 4);
      const p = e.panner(-0.5 + 0.5 * i, g);
      o.connect(p);
      nodes.push(o, p);
      this.oscs.push(o);
    }
    e.startLoop(this.oscs[0], t, undefined, releaser(nodes));
    e.startLoop(this.oscs[1], t);
    e.startLoop(this.oscs[2], t);
    this.gainP = new P(g.gain, 0.0005);
  }

  protected teardown(t: number) {
    this.eng.stopAll(this.oscs, t);
    this.oscs = [];
    this.gainP = null;
  }

  update(now: number, dt: number, level: number) {
    if (!this.alive(level, now, dt)) return;
    this.gainP?.to(level * 0.02, now, 0.35);
  }
}
