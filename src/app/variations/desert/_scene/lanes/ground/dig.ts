/**
 * Drag-to-dig: turns the dragged pointer's ground path into evenly spaced trench segments, each oriented along the
 * smoothed drag direction. The caller presses them (pressTrench) and throws sand (kickDig).
 */
export class DigPath {
  private lx = 0;
  private lz = 0;
  private valid = false;
  private dx = 1;
  private dz = 0;
  private travel = 0;

  reset() {
    this.valid = false;
    this.travel = 0;
  }

  /** The current smoothed drag direction (radians). */
  get heading() {
    return Math.atan2(this.dz, this.dx);
  }

  /**
   * Feed this frame's ground point. `R` is the trench radius here and `spacing` the distance between segments in
   * radii. Calls `emit(x, z, angle)` per segment; returns how many were emitted (at most `max`).
   */
  feed(x: number, z: number, R: number, spacing: number, max: number, emit: (x: number, z: number, angle: number) => void) {
    const step = Math.max(R * spacing, 1e-3);
    if (!this.valid) {
      this.valid = true;
      this.lx = x;
      this.lz = z;
      this.travel = 0;
      // Break the ground at the first touch.
      emit(x, z, this.heading);
      return 1;
    }
    const sx = x - this.lx;
    const sz = z - this.lz;
    const len = Math.hypot(sx, sz);
    if (len < 1e-4) return 0;
    if (len > step * 60) {
      this.lx = x;
      this.lz = z;
      this.travel = 0;
      return 0;
    }
    const ux = sx / len;
    const uz = sz / len;
    let hx = this.dx * 0.5 + ux * 0.5;
    let hz = this.dz * 0.5 + uz * 0.5;
    const hl = Math.hypot(hx, hz);
    if (hl > 1e-4) {
      hx /= hl;
      hz /= hl;
    } else {
      hx = ux;
      hz = uz;
    }
    this.dx = hx;
    this.dz = hz;
    const angle = Math.atan2(hz, hx);
    let n = 0;
    let along = 0;
    let remaining = len;
    while (this.travel + remaining >= step && n < max) {
      const need = step - this.travel;
      along += need;
      remaining -= need;
      this.travel = 0;
      const k = along / len;
      emit(this.lx + sx * k, this.lz + sz * k, angle);
      n++;
    }
    this.travel = Math.min(this.travel + remaining, step);
    this.lx = x;
    this.lz = z;
    return n;
  }
}
