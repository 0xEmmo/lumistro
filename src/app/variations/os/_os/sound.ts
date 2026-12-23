/**
 * LumiOS system sounds, synthesised with WebAudio so there are no files to load.
 * Nothing is created until the first user gesture calls ensure().
 */
export class OsSound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.6;

  /** Create or resume the audio context. Call only from a user gesture. */
  ensure() {
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume * 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.02);
  }

  getVolume() {
    return this.volume;
  }

  dispose() {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  }

  tap() {
    this.tone(1350, 0.04, 0.07, "sine", 0, 820);
  }

  press() {
    this.tone(520, 0.06, 0.08, "triangle", 0, 380);
  }

  unlock() {
    this.tone(587.3, 0.16, 0.1, "sine");
    this.tone(880, 0.22, 0.09, "sine", 0.07);
    this.tone(1318.5, 0.28, 0.05, "sine", 0.14);
  }

  lock() {
    this.tone(660, 0.07, 0.11, "triangle", 0, 420);
    this.tone(330, 0.12, 0.09, "triangle", 0.05, 240);
  }

  open() {
    this.sweep(380, 2200, 0.2, 0.05);
  }

  close() {
    this.sweep(1900, 360, 0.18, 0.045);
  }

  notify() {
    this.tone(1046.5, 0.3, 0.09, "sine");
    this.tone(1568, 0.42, 0.07, "sine", 0.11);
  }

  toggle(on: boolean) {
    this.tone(on ? 980 : 620, 0.05, 0.08, "sine", 0, on ? 1320 : 460);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType, delay = 0, slideTo?: number) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || !this.master || ctx.state !== "running") return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private sweep(from: number, to: number, dur: number, gain: number) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || !this.master || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}
