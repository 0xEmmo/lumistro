import type { Foot } from "./prints";

/** One footstep: where the print goes and which way it points. */
export interface Step {
  /** Print centre (world XZ). */
  x: number;
  z: number;
  /** Toe direction (radians, +X toward +Z), including the toe-out. */
  angle: number;
  /** Direction of travel (radians). */
  heading: number;
  foot: Foot;
  /** Print length, world units. */
  length: number;
  /** Seconds on the clock the stream is fed with, interpolated within the frame. */
  time: number;
}

export interface StrideOptions {
  /** Step length as a multiple of the print length (heel to heel, one foot to the other). */
  stride: number;
  /** Each foot sits this many print lengths either side of the line of travel. */
  lateral: number;
  /** Toes turn out by this much (radians). */
  toeOut: number;
  /** Most steps placed in one frame; extra travel is dropped. */
  maxPerFrame: number;
}

const DEFAULTS: StrideOptions = { stride: 1.85, lateral: 0.2, toeOut: 0.1, maxPerFrame: 4 };

/**
 * Turns a stream of pointer ground points into footsteps: one print every stride along the path, alternating feet,
 * each oriented along the smoothed direction of travel. Print size comes from `sizeAt(distance from the camera)`, so a
 * steady movement on screen makes steady steps whatever the depth.
 */
export class StrideEmitter {
  readonly opts: StrideOptions;
  private lx = 0;
  private lz = 0;
  private lt = 0;
  private valid = false;
  private dx = 1;
  private dz = 0;
  private travel = 0;
  private foot: Foot = 1;
  private step: Step = { x: 0, z: 0, angle: 0, heading: 0, foot: 1, length: 1, time: 0 };

  constructor(opts: Partial<StrideOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  /** Forget the path: the next point starts a new trail. */
  reset() {
    this.valid = false;
    this.travel = 0;
  }

  /**
   * Feed the pointer's ground point for this frame. `camX, camZ` locate the camera (for the size), `time` is the
   * clock now. Calls `emit` for each step placed; the Step object is reused, so copy what you keep.
   */
  feed(x: number, z: number, camX: number, camZ: number, time: number, sizeAt: (distance: number) => number, emit: (s: Step) => void) {
    const size = sizeAt(Math.hypot(x - camX, z - camZ));
    const strideLen = size * this.opts.stride;
    if (!this.valid) {
      this.valid = true;
      this.lx = x;
      this.lz = z;
      this.lt = time;
      // The first print lands half a stride in, so a trail starts almost under the pointer.
      this.travel = strideLen * 0.5;
      return;
    }
    const sx = x - this.lx;
    const sz = z - this.lz;
    const len = Math.hypot(sx, sz);
    if (len < 1e-4) return;
    if (len > strideLen * 12) {
      // A jump (the pointer left and came back somewhere else): start over.
      this.lx = x;
      this.lz = z;
      this.lt = time;
      this.travel = strideLen * 0.5;
      return;
    }
    const ux = sx / len;
    const uz = sz / len;
    // Smooth the heading so a wobbly hand still leaves a straight-ish trail; reversals still flip it quickly.
    let hx = this.dx * 0.4 + ux * 0.6;
    let hz = this.dz * 0.4 + uz * 0.6;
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

    let done = 0;
    let along = 0;
    let remaining = len;
    while (this.travel + remaining >= strideLen && done < this.opts.maxPerFrame) {
      const need = strideLen - this.travel;
      along += need;
      remaining -= need;
      this.travel = 0;
      const k = along / len;
      const px = this.lx + sx * k;
      const pz = this.lz + sz * k;
      const L = sizeAt(Math.hypot(px - camX, pz - camZ));
      const heading = Math.atan2(hz, hx);
      const foot = this.foot;
      const off = foot * this.opts.lateral * L;
      const st = this.step;
      st.x = px - hz * off;
      st.z = pz + hx * off;
      st.heading = heading;
      st.angle = heading + foot * this.opts.toeOut;
      st.foot = foot;
      st.length = L;
      st.time = this.lt + (time - this.lt) * k;
      emit(st);
      this.foot = foot === 1 ? -1 : 1;
      done++;
    }
    this.travel = Math.min(this.travel + remaining, strideLen);
    this.lx = x;
    this.lz = z;
    this.lt = time;
  }
}
