/**
 * Synthesised switch sounds. Nothing is loaded: every press is a filtered noise click,
 * a short pitched body and a low thud, with a touch of random variance so a run of
 * keystrokes never sounds like a loop. The context is created on the first gesture only.
 */

export type SoundKind = "alpha" | "mod" | "space" | "macro";

const TUNING: Record<SoundKind, { click: number; body: number; decay: number; level: number }> = {
  alpha: { click: 2500, body: 185, decay: 0.075, level: 1 },
  mod: { click: 2050, body: 150, decay: 0.09, level: 1.08 },
  space: { click: 1350, body: 98, decay: 0.15, level: 1.15 },
  macro: { click: 1750, body: 132, decay: 0.11, level: 1.12 },
};

type Ctor = typeof AudioContext;

export class Thock {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled = true;

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on && this.ctx && this.ctx.state === "running") void this.ctx.suspend().catch(() => {});
    if (on && this.ctx && this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
  }

  /** Call from a user gesture. Creates or resumes the context. */
  unlock() {
    if (!this.enabled) return;
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return;
    }
    const AC: Ctor | undefined =
      typeof window === "undefined"
        ? undefined
        : window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC({ latencyHint: "interactive" });
      const out = ctx.createGain();
      out.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      out.connect(comp).connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 0.25);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.ctx = ctx;
      this.out = out;
      this.noise = buf;
    } catch {
      this.ctx = null;
    }
  }

  get ready() {
    return !!this.ctx && this.enabled && this.ctx.state === "running";
  }

  private burst(t: number, freq: number, q: number, gain: number, decay: number, type: BiquadFilterType = "bandpass") {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.1, decay + 0.02);
  }

  private body(t: number, freq: number, gain: number, decay: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + decay * 0.8);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(lp).connect(g).connect(this.out!);
    osc.start(t);
    osc.stop(t + decay + 0.03);
  }

  down(kind: SoundKind, volume = 1) {
    if (!this.ready || !this.noise) return;
    const tune = TUNING[kind];
    const v = 1 + (Math.random() - 0.5) * 0.12;
    const t = this.ctx!.currentTime + 0.001;
    const lvl = tune.level * volume;
    this.burst(t, tune.click * v, 0.9, 0.42 * lvl, 0.028);
    this.body(t, tune.body * v, 0.5 * lvl, tune.decay);
    this.burst(t, 520 * v, 0.7, 0.32 * lvl, 0.05, "lowpass");
    if (kind === "space") {
      this.burst(t + 0.016, 1100 * v, 1.4, 0.16 * lvl, 0.035);
      this.burst(t + 0.031, 900 * v, 1.6, 0.08 * lvl, 0.03);
    }
  }

  up(kind: SoundKind, volume = 1) {
    if (!this.ready || !this.noise) return;
    const tune = TUNING[kind];
    const v = 1 + (Math.random() - 0.5) * 0.1;
    const t = this.ctx!.currentTime + 0.001;
    this.burst(t, tune.click * 1.3 * v, 1.1, 0.16 * tune.level * volume, 0.018);
    if (kind === "space") this.burst(t + 0.01, 1500 * v, 1.3, 0.08 * volume, 0.025);
  }

  dispose() {
    const ctx = this.ctx;
    this.ctx = null;
    this.out = null;
    this.noise = null;
    if (ctx) void ctx.close().catch(() => {});
  }
}
