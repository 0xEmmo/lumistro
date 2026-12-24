/**
 * Rhythm from event timestamps (seconds): footsteps or clicks. Keeps the last few beats in a ring and measures how
 * steady the intervals between them are with the coefficient of variation (standard deviation / mean).
 */
export class RhythmDetector {
  private readonly cap: number;
  private readonly times: Float64Array;
  private head = 0;
  private count = 0;
  private scratch = new Float64Array(16);

  constructor(capacity = 16) {
    this.cap = Math.max(4, capacity);
    this.times = new Float64Array(this.cap);
  }

  push(t: number) {
    this.times[this.head] = t;
    this.head = (this.head + 1) % this.cap;
    if (this.count < this.cap) this.count++;
  }

  clear() {
    this.count = 0;
  }

  /** Beats recorded (up to the capacity). */
  get beats() {
    return this.count;
  }

  /** Timestamp of the most recent beat, or -Infinity. */
  get last() {
    if (this.count === 0) return -Infinity;
    return this.times[(this.head - 1 + this.cap) % this.cap];
  }

  /** The i-th most recent interval (0 = latest), or NaN. */
  interval(i: number) {
    if (i < 0 || i + 1 >= this.count) return NaN;
    const a = this.times[(this.head - 1 - i + this.cap * 2) % this.cap];
    const b = this.times[(this.head - 2 - i + this.cap * 2) % this.cap];
    return a - b;
  }

  /** Mean of the last n intervals, or NaN when there are fewer. */
  mean(n: number) {
    if (n < 1 || n + 1 > this.count) return NaN;
    let s = 0;
    for (let i = 0; i < n; i++) s += this.interval(i);
    return s / n;
  }

  /** Coefficient of variation of the last n intervals, or Infinity when there are fewer. */
  cv(n: number) {
    if (n < 2 || n + 1 > this.count) return Infinity;
    const m = this.mean(n);
    if (!(m > 0)) return Infinity;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const d = this.interval(i) - m;
      v += d * d;
    }
    return Math.sqrt(v / n) / m;
  }

  /** Median of the last n intervals (n clamps to what is recorded; at least 2 needed), or NaN. */
  median(n: number) {
    const k = Math.min(n, this.count - 1, this.scratch.length);
    if (k < 2) return NaN;
    const a = this.scratch;
    for (let i = 0; i < k; i++) a[i] = this.interval(i);
    // Insertion sort: k is tiny.
    for (let i = 1; i < k; i++) {
      const v = a[i];
      let j = i - 1;
      while (j >= 0 && a[j] > v) {
        a[j + 1] = a[j];
        j--;
      }
      a[j + 1] = v;
    }
    return k % 2 ? a[(k - 1) >> 1] : (a[k / 2 - 1] + a[k / 2]) / 2;
  }

  /** How many of the last n intervals stray more than `tol` (a fraction) from their median. Robust to one stumble. */
  outliers(n: number, tol: number) {
    const m = this.median(n);
    if (!(m > 0)) return n;
    const k = Math.min(n, this.count - 1);
    let out = 0;
    for (let i = 0; i < k; i++) if (Math.abs(this.interval(i) - m) > tol * m) out++;
    return out;
  }

  /** The last n intervals are steady (cv below maxCv) and their mean lies in [minI, maxI] seconds. */
  steady(n: number, maxCv: number, minI: number, maxI: number) {
    const m = this.mean(n);
    if (!(m >= minI && m <= maxI)) return false;
    return this.cv(n) < maxCv;
  }
}
