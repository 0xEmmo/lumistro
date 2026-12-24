/**
 * Scene time. `time` and `dt` are scaled (slow motion for spice vision, cinematic dips); `realTime` and `realDt`
 * are not. Several owners can scale time at once: the effective scale is the product of every request.
 */
export class TimeService {
  time = 0;
  dt = 0;
  realTime = 0;
  realDt = 0;
  frame = 0;
  /** Testing fast-forward from `?ff=` (1..12). */
  private base: number;
  private scales = new Map<string, number>();
  private scale = 1;

  constructor(base = 1) {
    this.base = base;
    this.scale = base;
  }

  /** The current multiplier (base × every request). */
  get timeScale() {
    return this.scale;
  }

  /** Request a time scale under an owner id (1 removes it). Values are clamped to 0..4. */
  setScale(id: string, scale: number) {
    const s = Math.min(Math.max(scale, 0), 4);
    if (s === 1) this.scales.delete(id);
    else this.scales.set(id, s);
    this.recompute();
  }

  clearScale(id: string) {
    if (this.scales.delete(id)) this.recompute();
  }

  private recompute() {
    let s = this.base;
    for (const v of this.scales.values()) s *= v;
    this.scale = s;
  }

  /** Advance one frame. The raw frame time is clamped to [0, 0.05] s before scaling. */
  advance(rawSeconds: number) {
    const raw = Math.min(Math.max(rawSeconds, 0), 0.05);
    this.realDt = raw;
    this.dt = raw * this.scale;
    this.realTime += raw;
    this.time += this.dt;
    this.frame++;
  }
}
