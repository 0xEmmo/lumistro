import { Drift, clamp, mtof, rnd } from "./dsp";
import { P, ad, type AudioEngine, type Spatial } from "./engine";

/*
 * The bed (L6): drones, the "singing sands" (noise through narrow resonances tuned to the chord), the airy
 * shimmer of noon, the dusk pulse, and night bells. Long-lived layers start on demand and stop after silence.
 */

/** Base for layers whose sources run only while audible. */
export abstract class Layer {
  protected running = false;
  private quiet = 0;
  constructor(protected readonly eng: AudioEngine) {}
  protected abstract build(t: number): void;
  protected abstract teardown(t: number): void;
  /** Start above the threshold, stop after 2.5 s below it. Returns whether the layer is running. */
  protected alive(level: number, now: number, dt: number) {
    if (level > 0.002) {
      this.quiet = 0;
      if (!this.running) {
        this.running = true;
        this.build(now);
      }
      return true;
    }
    if (this.running) {
      this.quiet += dt;
      if (this.quiet > 2.5) {
        this.running = false;
        this.teardown(now);
        return false;
      }
      return true;
    }
    return false;
  }
  get on() {
    return this.running;
  }
  dispose(t: number) {
    if (!this.running) return;
    this.running = false;
    this.teardown(t);
  }
}

/** Disconnect a list of nodes once a source has ended. */
export const releaser = (nodes: AudioNode[]) => () => {
  for (const n of nodes) n.disconnect();
};

/* ------------------------------------------------------------------ drone */

class DroneVoice {
  private srcs: OscillatorNode[] = [];
  private readonly filter: BiquadFilterNode;
  private readonly amp: GainNode;
  private readonly cutP: P;
  private readonly ampP: P;
  private readonly cutDrift: Drift;
  private readonly ampDrift: Drift;
  private readonly tuneDrift: Drift;
  private tuneP: P | null = null;
  private midi: number;

  constructor(
    private readonly eng: AudioEngine,
    dest: AudioNode,
    pan: number,
    midi: number,
  ) {
    this.midi = midi;
    const p = eng.panner(pan, dest);
    const send = eng.gain(0.32, eng.send);
    p.connect(send);
    this.amp = eng.gain(0, p);
    this.filter = eng.filter("lowpass", 400, 0.9, this.amp);
    this.cutP = new P(this.filter.frequency, 0.02, true);
    this.ampP = new P(this.amp.gain, 0.0005);
    this.cutDrift = new Drift(eng.rng, 0, 0.12, 0.45);
    this.ampDrift = new Drift(eng.rng, 0, 0.15, 0.4);
    this.tuneDrift = new Drift(eng.rng, 0, 0.08, 0.5);
  }

  start(t: number) {
    if (this.srcs.length) return;
    const e = this.eng;
    const f = mtof(this.midi);
    const a = e.osc("sawtooth", f, -7);
    const b = e.osc("sawtooth", f, 6);
    const c = e.osc("triangle", f * 2, 3);
    const cg = e.gain(0.22, this.filter);
    a.connect(this.filter);
    b.connect(this.filter);
    c.connect(cg);
    e.startLoop(a, t, undefined, releaser([a, b, c, cg]));
    e.startLoop(b, t);
    e.startLoop(c, t);
    this.srcs = [a, b, c];
    this.tuneP = new P(b.detune, 0.4);
  }

  stop(t: number) {
    this.eng.stopAll(this.srcs, t);
    this.srcs = [];
    this.tuneP = null;
  }

  pitch(midi: number, t: number, tau: number) {
    this.midi = midi;
    if (!this.srcs.length) return;
    const f = mtof(midi);
    this.srcs[0].frequency.setTargetAtTime(f, t, tau);
    this.srcs[1].frequency.setTargetAtTime(f, t, tau);
    this.srcs[2].frequency.setTargetAtTime(f * 2, t, tau);
  }

  get note() {
    return this.midi;
  }

  apply(now: number, dt: number, level: number, cut: number) {
    const dc = this.cutDrift.step(dt);
    const da = this.ampDrift.step(dt);
    this.cutP.to(clamp(cut * Math.pow(2, 0.6 * dc), 60, 9000), now, 0.4);
    this.ampP.to(Math.max(0, level * (0.8 + 0.2 * clamp(da, -1, 1))), now, 0.5);
    // The chorus between the two saws wanders, so the beating never settles into a pattern.
    this.tuneP?.to(6 + 7 * clamp(this.tuneDrift.step(dt), -1, 1), now, 1.5);
  }
}

export interface DroneParams {
  level: number;
  cut: number;
  sub: number;
  sing: number;
}

export class Drone {
  private readonly voices: DroneVoice[] = [];
  private readonly subGain: GainNode;
  private readonly subP: P;
  private sub: OscillatorNode | null = null;
  private subNote = 26;
  private singSrc: AudioBufferSourceNode | null = null;
  private readonly singFilters: BiquadFilterNode[] = [];
  private readonly singGains: GainNode[] = [];
  private readonly singP: P[] = [];
  private readonly singDrift: Drift[] = [];
  private running = false;
  private active = Infinity;

  constructor(
    private readonly eng: AudioEngine,
    count: number,
    dest: AudioNode,
  ) {
    for (let i = 0; i < count; i++) {
      const pan = count === 1 ? 0 : -0.55 + (1.1 * i) / (count - 1);
      this.voices.push(new DroneVoice(eng, dest, pan, 38 + 7 * i));
    }
    this.subGain = eng.gain(0, dest);
    this.subP = new P(this.subGain.gain, 0.0005);
    // Singing sands: three resonances on noise, tuned to chord tones two octaves up.
    const sendSing = eng.gain(0.55, eng.send);
    for (let i = 0; i < 3; i++) {
      const pan = eng.panner(-0.6 + 0.6 * i, dest);
      pan.connect(sendSing);
      const g = eng.gain(0, pan);
      const f = eng.filter("bandpass", 440 * (i + 1), 38, g);
      this.singFilters.push(f);
      this.singGains.push(g);
      this.singP.push(new P(g.gain, 0.0005));
      this.singDrift.push(new Drift(eng.rng, 0, 0.18, 0.5));
    }
  }

  /** Tier cap: voices past `n` fall silent. */
  limit(n: number, t: number) {
    this.active = Math.max(1, n);
    for (let i = 0; i < this.voices.length; i++) {
      if (i >= this.active) this.voices[i].stop(t);
      else if (this.running) this.voices[i].start(t);
    }
  }

  start(t: number) {
    if (this.running) return;
    this.running = true;
    for (let i = 0; i < this.voices.length && i < this.active; i++) this.voices[i].start(t);
    const e = this.eng;
    const sub = e.osc("sine", mtof(this.subNote));
    sub.connect(this.subGain);
    e.startLoop(sub, t, undefined, releaser([sub]));
    this.sub = sub;
    const n = e.buffer(e.pink, true);
    for (const f of this.singFilters) n.connect(f);
    e.startLoop(n, t, e.offset(e.pink), releaser([n]));
    this.singSrc = n;
  }

  stop(t: number) {
    if (!this.running) return;
    this.running = false;
    for (const v of this.voices) v.stop(t);
    this.eng.stopAll([this.sub, this.singSrc], t);
    this.sub = null;
    this.singSrc = null;
  }

  /** Voice-lead into a chord: sorted notes onto sorted voices; extra voices double the root and fifth up an octave. */
  setChord(notes: readonly number[], t: number, tau: number) {
    const n = notes.length;
    const count = this.voices.length;
    for (let i = 0; i < count; i++) {
      let m: number;
      if (count <= n) m = notes[Math.round((i * (n - 1)) / Math.max(1, count - 1))];
      else m = i < n ? notes[i] : notes[(i - n) % Math.min(2, n)] + 12;
      this.voices[i].pitch(m, t, tau);
    }
    this.subNote = notes[0] - 12;
    if (this.sub) this.sub.frequency.setTargetAtTime(mtof(this.subNote), t, tau);
    // The resonances sing the upper chord tones, two octaves up.
    for (let i = 0; i < this.singFilters.length; i++) {
      const m = notes[Math.min(n - 1, 1 + i)] + 24;
      this.singFilters[i].frequency.setTargetAtTime(mtof(m), t, tau);
    }
  }

  update(now: number, dt: number, p: DroneParams) {
    if (!this.running) return;
    const lv = p.level * 0.06;
    for (const v of this.voices) v.apply(now, dt, lv, p.cut);
    this.subP.to(p.sub * 0.05, now, 0.6);
    for (let i = 0; i < this.singGains.length; i++) {
      const d = this.singDrift[i].step(dt);
      // Each resonance breathes in and out on its own; at times one sings alone.
      const k = clamp(0.5 + 0.5 * d, 0, 1);
      this.singP[i].to(p.sing * 4.5 * k * k, now, 0.8);
    }
  }
}

/* ---------------------------------------------------------------- shimmer */

/** Noon air: four high sine partials on chord tones, each breathing on its own, plus a breath of high noise. */
export class Shimmer extends Layer {
  private oscs: OscillatorNode[] = [];
  private gains: GainNode[] = [];
  private gp: P[] = [];
  private air: AudioBufferSourceNode | null = null;
  private airGain: GainNode | null = null;
  private airP: P | null = null;
  private readonly drifts: Drift[] = [];
  private notes: number[] = [74, 81, 88, 90];
  private readonly out: GainNode;

  constructor(eng: AudioEngine, dest: AudioNode) {
    super(eng);
    this.out = eng.gain(1, dest);
    const send = eng.gain(0.7, eng.send);
    this.out.connect(send);
    for (let i = 0; i < 4; i++) this.drifts.push(new Drift(eng.rng, 0, 0.2, 0.6));
  }

  setNotes(notes: readonly number[], t: number, tau: number) {
    for (let i = 0; i < 4; i++) {
      this.notes[i] = notes[i % notes.length];
      if (this.oscs[i]) this.oscs[i].frequency.setTargetAtTime(mtof(this.notes[i]), t, tau);
    }
  }

  protected build(t: number) {
    const e = this.eng;
    const nodes: AudioNode[] = [];
    for (let i = 0; i < 4; i++) {
      const pan = e.panner(-0.7 + (1.4 * i) / 3, this.out);
      const g = e.gain(0, pan);
      const o = e.osc("sine", mtof(this.notes[i]), (i - 1.5) * 3);
      o.connect(g);
      this.oscs.push(o);
      this.gains.push(g);
      this.gp.push(new P(g.gain, 0.0003));
      nodes.push(o, g, pan);
    }
    const air = e.buffer(e.pink, true);
    const hp = e.filter("highpass", 6500, 0.6);
    const ag = e.gain(0, this.out);
    air.connect(hp);
    hp.connect(ag);
    nodes.push(air, hp, ag);
    this.air = air;
    this.airGain = ag;
    this.airP = new P(ag.gain, 0.0003);
    e.startLoop(this.oscs[0], t, undefined, releaser(nodes));
    for (let i = 1; i < 4; i++) e.startLoop(this.oscs[i], t);
    e.startLoop(air, t, e.offset(e.pink));
  }

  protected teardown(t: number) {
    this.eng.stopAll([...this.oscs, this.air], t);
    this.oscs = [];
    this.gains = [];
    this.gp = [];
    this.air = null;
    this.airGain = null;
    this.airP = null;
  }

  update(now: number, dt: number, level: number) {
    if (!this.alive(level, now, dt)) return;
    for (let i = 0; i < this.gp.length; i++) {
      const d = clamp(0.5 + 0.5 * this.drifts[i].step(dt), 0, 1);
      this.gp[i].to(level * 0.035 * d, now, 0.9);
    }
    this.airP?.to(level * 0.12, now, 1);
  }
}

/* ------------------------------------------------------------------ pulse */

/** The ostinato: semitones above the root per sixteenth, -1 for a rest. */
const BASS: readonly number[] = [0, -1, -1, 0, -1, -1, -1, -1, 7, -1, -1, 0, -1, -1, 10, -1];

/** Dusk pulse: a low frame drum, a dry tick, and a plucked bass ostinato, scheduled ahead in sixteenths. */
export class Pulse {
  private next = -1;
  private step = 0;

  constructor(
    private readonly eng: AudioEngine,
    private readonly dest: AudioNode,
  ) {}

  /** When the next bar starts (step 0), or -1 when the pulse is not running. */
  nextBar(tempo: number) {
    if (this.next < 0) return -1;
    const sixteenth = 60 / Math.max(30, tempo) / 4;
    return this.next + ((16 - this.step) % 16) * sixteenth;
  }

  /** Schedule the next 300 ms. `root` is the chord's lowest note. */
  update(now: number, level: number, tempo: number, root: number, full: boolean) {
    if (level < 0.02) {
      this.next = -1;
      return;
    }
    const sixteenth = 60 / Math.max(30, tempo) / 4;
    if (this.next < now) {
      this.next = now + 0.05;
      this.step = 0;
    }
    const horizon = now + 0.3;
    while (this.next < horizon) {
      this.hit(this.step, this.next, level, root, full);
      this.next += sixteenth;
      this.step = (this.step + 1) % 16;
    }
  }

  private hit(step: number, t: number, level: number, root: number, full: boolean) {
    const e = this.eng;
    const human = rnd(e.rng, -0.005, 0.005);
    const at = t + human;
    if (step === 0 || step === 10) this.drum(at, level * (step === 0 ? 1 : 0.8));
    else if (full && (step === 6 || step === 13)) this.drum(at, level * 0.32);
    if (step % 2 === 0) this.tick(at, level * (step % 4 === 2 ? 0.7 : 0.32));
    else if (e.rng() < 0.12) this.tick(at, level * 0.15);
    if (full) {
      const iv = BASS[step];
      if (iv >= 0) this.bass(at, root + 12 + iv, level * (step === 0 ? 1 : 0.7));
    }
  }

  private drum(t: number, vel: number) {
    const e = this.eng;
    const c = e.cue(0, 0.6, this.dest, undefined, 0.18);
    if (!c) return;
    const o = e.osc("sine", 64);
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(43, t + 0.12);
    const g = e.gain(0);
    const sh = e.shaper(e.soft, c.out);
    o.connect(g);
    g.connect(sh);
    ad(g.gain, t, 0.22 * vel, 0.004, 0.4);
    c.play(o, t, t + 0.5);
    const n = e.buffer(e.brown);
    const bp = e.filter("bandpass", 190, 1.4);
    const ng = e.gain(0, c.out);
    n.connect(bp);
    bp.connect(ng);
    ad(ng.gain, t, 0.2 * vel, 0.002, 0.12);
    c.play(n, t, t + 0.2);
  }

  private tick(t: number, vel: number) {
    const e = this.eng;
    const c = e.cue(0, 0.12, this.dest, { pan: rnd(e.rng, -0.35, 0.35) }, 0.1);
    if (!c) return;
    const n = e.buffer(e.grains, false, rnd(e.rng, 0.9, 1.15));
    const bp = e.filter("bandpass", 6800, 1.1);
    const g = e.gain(0, c.out);
    n.connect(bp);
    bp.connect(g);
    ad(g.gain, t, 0.1 * vel, 0.002, 0.05);
    c.play(n, t, t + 0.09);
  }

  private bass(t: number, midi: number, vel: number) {
    const e = this.eng;
    const c = e.cue(0, 0.45, this.dest, undefined, 0.08);
    if (!c) return;
    const o = e.osc("sawtooth", mtof(midi));
    const lp = e.filter("lowpass", 900, 2.2);
    const g = e.gain(0, c.out);
    o.connect(lp);
    lp.connect(g);
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(130, t + 0.22);
    ad(g.gain, t, 0.045 * vel, 0.006, 0.32);
    c.play(o, t, t + 0.4);
  }
}

/* ------------------------------------------------------------------ bells */

/** A night bell: FM with a falling index and an inharmonic partial, very long tail into the reverb. */
export function bell(e: AudioEngine, midi: number, vel: number, where?: Spatial) {
  const c = e.cue(0, 6, e.bed, where, 0.75);
  if (!c) return;
  const t = e.at();
  const f = mtof(midi);
  const car = e.osc("sine", f);
  const mod = e.osc("sine", f * 3.5);
  const mg = e.gain(0);
  mod.connect(mg);
  mg.connect(car.frequency);
  mg.gain.setValueAtTime(f * 2 * vel, t);
  mg.gain.setTargetAtTime(0, t, 0.35);
  const g = e.gain(0, c.out);
  car.connect(g);
  ad(g.gain, t, 0.085 * vel, 0.004, 4.6);
  const p2 = e.osc("sine", f * 2.76);
  const g2 = e.gain(0, c.out);
  p2.connect(g2);
  ad(g2.gain, t, 0.025 * vel, 0.003, 2.2);
  c.play(car, t, t + 5.2);
  c.play(mod, t, t + 5.2);
  c.play(p2, t, t + 2.6);
}
