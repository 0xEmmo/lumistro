import { mtof, rnd } from "./dsp";
import { P, type AudioEngine } from "./engine";

/*
 * The voice synth (L6): sources shaped by parallel band-pass formants into sung vowels. Every voice in a section
 * sings the same vowel, and formant filtering is linear, so the whole ensemble shares one filter bank: the choir
 * costs one bank plus a few nodes per singer.
 */

export type VoiceType = "bass" | "tenor" | "alto" | "soprano";

/** Formant centre (Hz), level (dB) and bandwidth (Hz), after the classic sung-vowel tables. */
type Formant = readonly [number, number, number];

const VOWELS: Record<VoiceType, { a: readonly Formant[]; o: readonly Formant[] }> = {
  bass: {
    a: [[600, 0, 60], [1040, -7, 70], [2250, -9, 110], [2450, -9, 120], [2750, -20, 130]],
    o: [[400, 0, 40], [750, -11, 80], [2400, -21, 100], [2600, -20, 120], [2900, -40, 120]],
  },
  tenor: {
    a: [[650, 0, 80], [1080, -6, 90], [2650, -7, 120], [2900, -8, 130], [3250, -22, 140]],
    o: [[400, 0, 40], [800, -10, 80], [2600, -12, 100], [2800, -12, 120], [3000, -26, 120]],
  },
  alto: {
    a: [[800, 0, 80], [1150, -4, 90], [2800, -20, 120], [3500, -36, 130], [4950, -60, 140]],
    o: [[450, 0, 70], [800, -9, 80], [2830, -16, 100], [3500, -28, 130], [4950, -55, 135]],
  },
  soprano: {
    a: [[800, 0, 80], [1150, -6, 90], [2900, -32, 120], [3900, -20, 130], [4950, -50, 140]],
    o: [[450, 0, 70], [800, -11, 80], [2830, -22, 100], [3800, -22, 130], [4950, -50, 135]],
  },
};

/** Parallel band-pass formants. Vowel 0 is "ah", 1 is "oh"; anything between morphs. */
export class FormantBank {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly filters: BiquadFilterNode[] = [];
  private readonly gains: GainNode[] = [];
  private readonly table: { a: readonly Formant[]; o: readonly Formant[] };
  private vowel = -1;

  constructor(
    eng: AudioEngine,
    type: VoiceType,
    count: 3 | 5,
    dest: AudioNode,
    private readonly makeup: number,
    private readonly widen: number,
  ) {
    this.table = VOWELS[type];
    this.input = eng.gain(1);
    this.output = eng.gain(1, dest);
    for (let i = 0; i < count; i++) {
      const [hz, , bw] = this.table.a[i];
      const f = eng.filter("bandpass", hz, hz / (bw * widen), undefined);
      const g = eng.gain(0, this.output);
      this.input.connect(f);
      f.connect(g);
      this.filters.push(f);
      this.gains.push(g);
    }
    // A little of the raw source, darkened, gives the vowel a chest.
    const body = eng.filter("lowpass", 520, 0.5);
    const bodyGain = eng.gain(0.05 * makeup, this.output);
    this.input.connect(body);
    body.connect(bodyGain);
    this.setVowel(0.5, eng.ctx.currentTime, 0);
  }

  setVowel(v: number, t: number, tau: number) {
    if (Math.abs(v - this.vowel) < 0.01) return;
    this.vowel = v;
    for (let i = 0; i < this.filters.length; i++) {
      const [ha, da, ba] = this.table.a[i];
      const [ho, dd, bo] = this.table.o[i];
      const hz = ha * Math.pow(ho / ha, v);
      const db = da + (dd - da) * v;
      const bw = (ba + (bo - ba) * v) * this.widen;
      const lin = Math.pow(10, db / 20) * this.makeup;
      if (tau <= 0) {
        this.filters[i].frequency.setValueAtTime(hz, t);
        this.filters[i].Q.setValueAtTime(hz / bw, t);
        this.gains[i].gain.setValueAtTime(lin, t);
      } else {
        this.filters[i].frequency.setTargetAtTime(hz, t, tau);
        this.filters[i].Q.setTargetAtTime(hz / bw, t, tau);
        this.gains[i].gain.setTargetAtTime(lin, t, tau);
      }
    }
  }
}

export interface SingerConfig {
  detune: number;
  vibRate: number;
  vibCents: number;
  /** Level of the pulse source mixed under the voice source. */
  pulse: number;
}

/** One sung line: a voice-like source plus a pulse, with vibrato. Oscillators exist only while it sings. */
export class Singer {
  readonly amp: GainNode;
  private readonly ampP: P;
  private o1: OscillatorNode | null = null;
  private o2: OscillatorNode | null = null;
  private vib: OscillatorNode | null = null;
  private vibDepth: GainNode | null = null;
  private g2: GainNode | null = null;
  private freq = 110;

  constructor(
    private readonly eng: AudioEngine,
    dest: AudioNode,
    private readonly cfg: SingerConfig,
  ) {
    this.amp = eng.gain(0, dest);
    this.ampP = new P(this.amp.gain, 0.002);
  }

  get on() {
    return this.o1 !== null;
  }

  start(t: number) {
    if (this.o1) return;
    const e = this.eng;
    const o1 = e.osc(e.voiceWave, this.freq, this.cfg.detune);
    const o2 = e.osc(e.pulseWave, this.freq, this.cfg.detune + 4);
    const g2 = e.gain(this.cfg.pulse, this.amp);
    o1.connect(this.amp);
    o2.connect(g2);
    const vib = e.ctx.createOscillator();
    vib.frequency.value = this.cfg.vibRate;
    const vibDepth = e.gain(this.cfg.vibCents);
    vib.connect(vibDepth);
    vibDepth.connect(o1.detune);
    vibDepth.connect(o2.detune);
    const nodes: AudioNode[] = [o1, o2, g2, vib, vibDepth];
    const release = () => {
      for (const n of nodes) n.disconnect();
    };
    e.startLoop(o1, t, undefined, release);
    e.startLoop(o2, t);
    // A random start gives every singer its own vibrato phase.
    e.startLoop(vib, t + e.rng() * 0.2);
    this.o1 = o1;
    this.o2 = o2;
    this.vib = vib;
    this.vibDepth = vibDepth;
    this.g2 = g2;
  }

  stop(t: number) {
    if (!this.o1) return;
    this.eng.stopAll([this.o1, this.o2, this.vib], t);
    this.o1 = this.o2 = this.vib = null;
    this.vibDepth = this.g2 = null;
  }

  /** Glide to a note (tau 0 jumps). */
  pitch(midi: number, t: number, tau: number) {
    this.freq = mtof(midi);
    if (!this.o1 || !this.o2) return;
    if (tau <= 0) {
      this.o1.frequency.setValueAtTime(this.freq, t);
      this.o2.frequency.setValueAtTime(this.freq, t);
    } else {
      this.o1.frequency.setTargetAtTime(this.freq, t, tau);
      this.o2.frequency.setTargetAtTime(this.freq, t, tau);
    }
  }

  /** A sung onset: start a little flat and settle onto the note. */
  scoop(midi: number, t: number, cents: number, tau: number) {
    this.freq = mtof(midi);
    if (!this.o1 || !this.o2) return;
    const from = this.freq * Math.pow(2, -cents / 1200);
    this.o1.frequency.setValueAtTime(from, t);
    this.o2.frequency.setValueAtTime(from, t);
    this.o1.frequency.setTargetAtTime(this.freq, t, tau);
    this.o2.frequency.setTargetAtTime(this.freq, t, tau);
  }

  level(v: number, t: number, tau: number) {
    this.ampP.to(v, t, tau);
  }

  /** Vibrato that blooms after the onset, the way a held note opens. */
  vibrato(cents: number, t: number, delay: number) {
    if (!this.vibDepth) return;
    const g = this.vibDepth.gain;
    g.setValueAtTime(cents * 0.15, t);
    g.linearRampToValueAtTime(cents, t + Math.max(0.05, delay));
  }
}

/** The choir: a pool of singers through one shared formant bank, gliding between chords. */
export class Choir {
  readonly bank: FormantBank;
  private readonly singers: Singer[] = [];
  private readonly bus: GainNode;
  private readonly busP: P;
  private running = false;
  private quiet = 0;
  private active = Infinity;

  constructor(
    private readonly eng: AudioEngine,
    count: number,
    type: VoiceType,
    formants: 3 | 5,
    dest: AudioNode,
    wet: number,
  ) {
    this.bank = new FormantBank(eng, type, formants, dest, 0.42, 1.45);
    const send = eng.gain(wet, eng.send);
    this.bank.output.connect(send);
    this.bus = eng.gain(0, this.bank.input);
    this.busP = new P(this.bus.gain, 0.001);
    const per = 1 / Math.sqrt(Math.max(1, count));
    for (let i = 0; i < count; i++) {
      const s = new Singer(eng, this.bus, {
        detune: 0,
        vibRate: rnd(eng.rng, 4.5, 5.6),
        vibCents: rnd(eng.rng, 13, 22),
        pulse: 0.32,
      });
      s.level(per, eng.ctx.currentTime, 0.01);
      this.singers.push(s);
    }
  }

  get size() {
    return this.singers.length;
  }

  /** Tier cap: singers past `n` fall silent. */
  limit(n: number, t: number) {
    this.active = Math.max(1, n);
    for (let i = 0; i < this.singers.length; i++) {
      if (i >= this.active) this.singers[i].stop(t);
      else if (this.running) this.singers[i].start(t);
    }
  }

  /**
   * Spread the chord over the singers: each note gets a singer, then doublings are detuned a few cents apart so
   * the ensemble beats like a section rather than a single oscillator.
   */
  setChord(notes: readonly number[], t: number, tau: number) {
    const n = Math.max(1, notes.length);
    for (let i = 0; i < this.singers.length; i++) {
      const note = notes[i % n];
      const rep = Math.floor(i / n);
      const cents = rep === 0 ? 0 : (rep % 2 ? 1 : -1) * (5 + 4 * rep);
      this.singers[i].pitch(note + cents / 100, t, tau);
    }
  }

  /** Call every update: level 0..1, vowel 0 ("ah") .. 1 ("oh"). Sources start on demand and stop after silence. */
  update(now: number, dt: number, level: number, vowel: number, tau: number) {
    if (level > 0.003) {
      this.quiet = 0;
      if (!this.running) {
        this.running = true;
        for (let i = 0; i < this.singers.length && i < this.active; i++) this.singers[i].start(now);
      }
    } else if (this.running) {
      this.quiet += dt;
      if (this.quiet > 3) {
        this.running = false;
        for (const s of this.singers) s.stop(now + 0.05);
      }
    }
    this.busP.to(level, now, tau);
    this.bank.setVowel(vowel, now, 0.6);
  }

  dispose(t: number) {
    for (const s of this.singers) s.stop(t);
  }
}

export interface SoloNote {
  midi: number;
  t: number;
  dur: number;
  /** Portamento into this note instead of a fresh onset. */
  glide?: boolean;
  /** Ornament: quick neighbour notes sung just before this one. */
  grace?: readonly number[];
  /** 0..1 accent. */
  vel?: number;
}

/** The solo voice for the motif: a single singer with breath, stronger vibrato and portamento. */
export class Solo {
  private readonly bank: FormantBank;
  private readonly singer: Singer;
  private readonly bus: GainNode;
  private readonly breathGain: GainNode;
  private breath: AudioBufferSourceNode | null = null;
  busyUntil = 0;

  constructor(
    private readonly eng: AudioEngine,
    type: VoiceType,
    formants: 3 | 5,
    dest: AudioNode,
    wet: number,
  ) {
    this.bank = new FormantBank(eng, type, formants, dest, 0.38, 1.2);
    const send = eng.gain(wet, eng.send);
    this.bank.output.connect(send);
    this.bus = eng.gain(0, this.bank.input);
    this.singer = new Singer(eng, this.bus, { detune: 0, vibRate: 5.3, vibCents: 30, pulse: 0.22 });
    this.singer.level(1, eng.ctx.currentTime, 0.01);
    // Breath: band-limited noise through the same formants, following the phrase.
    this.breathGain = eng.gain(0, this.bank.input);
  }

  get busy() {
    return this.eng.ctx.currentTime < this.busyUntil;
  }

  /** Schedule a whole phrase. Notes must be in time order and start in the future. */
  play(notes: readonly SoloNote[], level: number, vowelFrom: number, vowelTo: number) {
    if (!notes.length) return;
    const e = this.eng;
    const t0 = notes[0].t;
    const last = notes[notes.length - 1];
    const end = last.t + last.dur;
    const s = this.singer;
    s.stop(t0 - 0.02);
    s.pitch(notes[0].midi, t0 - 0.06, 0);
    s.start(t0 - 0.05);
    const g = this.bus.gain;
    g.cancelScheduledValues(t0 - 0.06);
    g.setValueAtTime(0, t0 - 0.06);
    this.bank.setVowel(vowelFrom, t0, 0.01);
    this.bank.setVowel(vowelTo, t0 + 0.5, (end - t0) * 0.4);

    // A fresh breath source per phrase: band-limited noise through the same formants.
    if (this.breath) {
      try {
        this.breath.stop(t0);
      } catch {
        /* not started */
      }
    }
    const b = e.buffer(e.pink, true);
    const bp = e.filter("bandpass", 1600, 0.8);
    b.connect(bp);
    bp.connect(this.breathGain);
    e.startLoop(b, t0 - 0.05, e.offset(e.pink), () => {
      b.disconnect();
      bp.disconnect();
      if (this.breath === b) this.breath = null;
    });
    this.breath = b;
    const bg = this.breathGain.gain;
    bg.cancelScheduledValues(t0 - 0.06);
    bg.setValueAtTime(0, t0 - 0.06);

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const vel = level * (0.75 + 0.25 * (n.vel ?? 0.7));
      let t = n.t;
      if (n.grace && n.grace.length) {
        // Quick neighbour notes, each about 70 ms, leading into the note.
        const step = 0.07;
        const gt = t - step * n.grace.length;
        for (let k = 0; k < n.grace.length; k++) s.pitch(n.grace[k], gt + k * step, 0.012);
        t = n.t;
        s.pitch(n.midi, t, 0.015);
      } else if (n.glide && i > 0) {
        s.pitch(n.midi, t - 0.04, 0.07);
      } else {
        s.scoop(n.midi, t, 35, 0.04);
      }
      // Amplitude: swell into each note, with a small lift between notes unless gliding.
      if (!n.glide || i === 0) {
        g.setTargetAtTime(vel * 0.55, t - 0.02, 0.015);
        bg.setTargetAtTime(vel * 0.12, t - 0.02, 0.02);
      }
      g.setTargetAtTime(vel, t + 0.03, n.dur * 0.25);
      bg.setTargetAtTime(vel * 0.045, t + 0.05, 0.15);
      s.vibrato(30 + 10 * (n.vel ?? 0.5), t, Math.min(0.55, n.dur * 0.6));
      if (i === notes.length - 1) {
        g.setTargetAtTime(0, t + n.dur * 0.85, 0.35);
        bg.setTargetAtTime(0, t + n.dur * 0.85, 0.25);
      }
    }
    s.stop(end + 2.5);
    b.stop(end + 2.6);
    this.busyUntil = end + 2.5;
  }

  /** Fade the phrase out early (an attack begins). */
  fade(t: number) {
    if (!this.busy) return;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0, t, 0.25);
    this.breathGain.gain.cancelScheduledValues(t);
    this.breathGain.gain.setTargetAtTime(0, t, 0.2);
    this.singer.stop(t + 1.5);
    if (this.breath) {
      try {
        this.breath.stop(t + 1.5);
      } catch {
        /* not started */
      }
    }
    this.busyUntil = t + 1.5;
  }

  dispose(t: number) {
    this.singer.stop(t);
    if (this.breath) {
      try {
        this.breath.stop(t);
      } catch {
        /* not started */
      }
      this.breath = null;
    }
  }
}
