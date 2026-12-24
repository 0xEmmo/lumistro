import { TUNE } from "./config";

/*
 * Worm sign that hunts a moving point: a bulge of sand running just under the surface. It steers toward the point
 * (leading it a little) with a limited turning radius, speeds up as it closes, brakes to turn when it overshoots,
 * and sinks away when it loses you. The bulge is drawn with ridge stamps: one at the head every few units of travel,
 * and the matching negative a little behind, so the hump travels and leaves a low churned scar.
 */

export type SignMode = "off" | "chase" | "sink";

export interface SignHost {
  /** Press a ridge segment (negative strength takes it back down). */
  stamp(x: number, z: number, angle: number, radius: number, strength: number): void;
  /** Fraction of a stamp's height the wind fill leaves after `age` seconds. */
  keep(age: number): number;
}

export interface SignTarget {
  x: number;
  z: number;
  /** World velocity, units per second. */
  vx: number;
  vz: number;
}

const PEND = 7;
const PEND_CAP = 96;
const TAU = Math.PI * 2;
const wrap = (a: number) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export class WormSign {
  mode: SignMode = "off";
  /** Head position (world XZ), heading (radians, +X toward +Z) and speed (units/s). */
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  /** 0..1: how strongly the sign is running (it rises in and sinks out). */
  amp = 0;
  /** Ridge radius, world units. */
  R = 8;
  /** Distance to the target and 0..1 closeness (1 = on top of it). */
  dist = Infinity;
  closeness = 0;
  private time = 0;
  private travelled = 0;
  private nextStamp = 0;
  private wander = 0;
  private seed = 0;
  /** Ring of pressed segments waiting for their settle: x, z, angle, radius, strength, travel mark, time. */
  private pend = new Float32Array(PEND * PEND_CAP);
  private pHead = 0;
  private pCount = 0;
  private px = 0;
  private pz = 0;

  start(x: number, z: number, heading: number, R: number) {
    this.mode = "chase";
    this.x = this.px = x;
    this.z = this.pz = z;
    this.heading = heading;
    this.speed = 10;
    this.amp = 0;
    this.R = R;
    this.dist = Infinity;
    this.closeness = 0;
    this.time = 0;
    this.travelled = 0;
    this.nextStamp = 0;
    this.pCount = 0;
    this.seed = Math.random() * 10;
  }

  /** It lost you: slow, wander and sink. */
  sink() {
    if (this.mode === "chase") this.mode = "sink";
  }

  /** End now: every pending bulge segment settles at once. */
  stop(host: SignHost) {
    this.flush(host, Infinity);
    this.mode = "off";
    this.amp = 0;
    this.closeness = 0;
  }

  /** Drop every pending settle without stamping it (the height field was rebuilt, so there is nothing to take back). */
  forget() {
    this.pCount = 0;
  }

  /** Catch distance for the current size. */
  get catchRadius() {
    return Math.max(4, this.R * 0.55);
  }

  /** Advance one frame. Returns true on the frame the chase reaches the target; a null target means it hears nothing. */
  update(dt: number, target: SignTarget | null, host: SignHost): boolean {
    if (this.mode === "off" || dt <= 0) return false;
    this.time += dt;
    let desired = this.heading;
    let vT = this.speed;
    if (this.mode === "chase") {
      if (target) {
        const dx = target.x - this.x;
        const dz = target.z - this.z;
        this.dist = Math.hypot(dx, dz);
        if (this.dist < this.catchRadius) return true;
        // Lead the target a little, as a predator would.
        const lead = Math.min(this.dist / Math.max(this.speed, 1), 0.6) * 0.5;
        desired = Math.atan2(dz + target.vz * lead, dx + target.vx * lead);
        this.closeness = 1 - smooth(this.R * 2, this.R * 16, this.dist);
        // A slow, steady approach from afar, a rush at the end. The target's velocity is its drift (smoothed over a
        // second or so), so pacing back and forth doesn't make it faster.
        const tSpeed = Math.hypot(target.vx, target.vz);
        vT = 16 + 30 * this.closeness + 0.9 * tSpeed;
        // Overshot: brake hard so the turn tightens instead of orbiting.
        if (Math.abs(wrap(desired - this.heading)) > 1.6) vT *= 0.5;
        vT = Math.min(vT, 100);
      } else {
        // Nothing to hear: it stops and waits under the sand.
        vT = 3;
      }
      this.amp = Math.min(1, this.amp + dt / 0.9);
    } else {
      // Sinking: slow down, wander, fade.
      vT = 9;
      this.wander += dt;
      desired = this.heading + Math.sin(this.wander * 1.3 + this.seed) * 0.9;
      this.amp = Math.max(0, this.amp - dt / 2.2);
      this.closeness *= Math.exp(-dt * 2);
    }
    const accel = vT > this.speed ? 55 : 95;
    this.speed += Math.min(Math.max(vT - this.speed, -accel * dt), accel * dt);
    const turnRadius = this.mode === "chase" ? this.R * (4 - 2.6 * this.closeness) : this.R * 3;
    const omega = this.speed / Math.max(turnRadius, 1);
    const delta = wrap(desired - this.heading);
    this.heading = wrap(this.heading + Math.min(Math.max(delta, -omega * dt), omega * dt));

    this.px = this.x;
    this.pz = this.z;
    const step = this.speed * dt;
    this.x += Math.cos(this.heading) * step;
    this.z += Math.sin(this.heading) * step;
    const t0 = this.travelled;
    this.travelled += step;
    this.press(host, t0, step);
    this.flush(host, this.travelled - TUNE.ridgeLag * this.R);
    if (this.mode === "sink" && this.amp <= 0.001) this.stop(host);
    return false;
  }

  /** Ridge segments at even spacing along this frame's travel. */
  private press(host: SignHost, t0: number, step: number) {
    const spacing = Math.max(TUNE.ridgeSpacing * this.R, 0.5);
    const s = TUNE.ridgeStrength * this.amp;
    let n = 0;
    while (this.nextStamp <= this.travelled && n < 4) {
      const k = step > 1e-5 ? Math.min(Math.max((this.nextStamp - t0) / step, 0), 1) : 1;
      const x = this.px + (this.x - this.px) * k;
      const z = this.pz + (this.z - this.pz) * k;
      if (s > 0.004) {
        host.stamp(x, z, this.heading, this.R, s);
        this.queue(x, z, this.heading, this.R, s, this.nextStamp, this.time);
      }
      this.nextStamp += spacing;
      n++;
    }
    if (this.nextStamp <= this.travelled) this.nextStamp = this.travelled + spacing;
  }

  private queue(x: number, z: number, angle: number, R: number, s: number, mark: number, time: number) {
    if (this.pCount === PEND_CAP) return;
    const i = ((this.pHead + this.pCount) % PEND_CAP) * PEND;
    const p = this.pend;
    p[i] = x;
    p[i + 1] = z;
    p[i + 2] = angle;
    p[i + 3] = R;
    p[i + 4] = s;
    p[i + 5] = mark;
    p[i + 6] = time;
    this.pCount++;
  }

  /** Settle every pending segment pressed before travel mark `upTo`: take back all but the residual scar. */
  private flush(host: SignHost, upTo: number) {
    const p = this.pend;
    const back = 1 - TUNE.ridgeResidual;
    while (this.pCount > 0) {
      const i = this.pHead * PEND;
      if (p[i + 5] > upTo) break;
      host.stamp(p[i], p[i + 1], p[i + 2], p[i + 3], -p[i + 4] * back * host.keep(this.time - p[i + 6]));
      this.pHead = (this.pHead + 1) % PEND_CAP;
      this.pCount--;
    }
  }
}
