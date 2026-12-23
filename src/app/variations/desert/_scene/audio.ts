/** Everything you hear is synthesised: thumps, the rumble of the worm, the roar and the wind. */
export class DesertAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private brown: AudioBuffer | null = null;
  private white: AudioBuffer | null = null;
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private hissGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  enabled: boolean;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  /** Must run inside a user gesture the first time. */
  ensure() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master = ctx.createGain();
      this.master.gain.value = 0.85;
      this.master.connect(comp).connect(ctx.destination);
      this.brown = this.noise(ctx, true);
      this.white = this.noise(ctx, false);

      this.rumbleFilter = ctx.createBiquadFilter();
      this.rumbleFilter.type = "lowpass";
      this.rumbleFilter.frequency.value = 140;
      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0;
      this.loop(this.brown).connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.master);

      const hissFilter = ctx.createBiquadFilter();
      hissFilter.type = "bandpass";
      hissFilter.frequency.value = 2600;
      hissFilter.Q.value = 0.6;
      this.hissGain = ctx.createGain();
      this.hissGain.gain.value = 0;
      this.loop(this.white).connect(hissFilter).connect(this.hissGain).connect(this.master);

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 520;
      windFilter.Q.value = 0.7;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.09;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 240;
      lfo.connect(lfoGain).connect(windFilter.frequency);
      lfo.start();
      this.sources.push(lfo);
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      this.loop(this.brown).connect(windFilter).connect(this.windGain).connect(this.master);
      this.windGain.gain.setTargetAtTime(0.16, ctx.currentTime, 1.5);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) this.ensure();
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.08);
  }

  private noise(ctx: AudioContext, brown: boolean) {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  private loop(buf: AudioBuffer) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start();
    this.sources.push(src);
    return src;
  }

  private live() {
    return this.ctx && this.master && this.enabled ? this.ctx : null;
  }

  thump(strength = 1) {
    const ctx = this.live();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.22);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * strength, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.45);
    const click = ctx.createBufferSource();
    click.buffer = this.white;
    const cf = ctx.createBiquadFilter();
    cf.type = "bandpass";
    cf.frequency.value = 900;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.22 * strength, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    click.connect(cf).connect(cg).connect(this.master!);
    click.start(t);
    click.stop(t + 0.06);
  }

  /** 0..1, eased toward its target. */
  rumble(level: number, cutoff = 140) {
    const ctx = this.live();
    if (!ctx || !this.rumbleGain || !this.rumbleFilter) return;
    this.rumbleGain.gain.setTargetAtTime(level * 1.1, ctx.currentTime, 0.25);
    this.rumbleFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.3);
  }

  hiss(level: number) {
    const ctx = this.live();
    if (!ctx || !this.hissGain) return;
    this.hissGain.gain.setTargetAtTime(level * 0.12, ctx.currentTime, 0.3);
  }

  roar(strength = 1) {
    const ctx = this.live();
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 3.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1.4 * strength, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.8);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + 4);
    const sub = ctx.createOscillator();
    sub.frequency.setValueAtTime(46, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 3);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.7 * strength, t + 0.2);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    sub.connect(sg).connect(this.master!);
    sub.start(t);
    sub.stop(t + 3.5);
  }

  dispose() {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources = [];
    if (this.ctx) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }
}
