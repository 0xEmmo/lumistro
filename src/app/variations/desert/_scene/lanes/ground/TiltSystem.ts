import * as THREE from "three";
import { clock } from "../../core/input";
import type { Ctx, Frame, System } from "../../core/types";
import { TiltSensor, type TiltStatus } from "./tilt";

/*
 * #17 Tilt (L2). Phone tilt becomes a smoothed vector in ctx.input.tilt (the camera director adds it to the parallax)
 * and nudges the sun and the haze through ctx.atmosphere.offsets. The neutral pose follows how the phone is held, so
 * any grip settles level in a few seconds and only the tilting itself moves the view.
 * Fallbacks: a touch screen without working motion (no sensor, permission not given yet or refused, or a sandbox that
 * blocks it) steers the same tilt with a held, moving finger, easing back on release. A desktop with no touch screen
 * never asks for motion at all (no prompt on a mouse click) and does nothing. Off under reduced motion.
 */

export type TiltSource = "none" | "sensor" | "touch";

export interface TiltApi {
  readonly status: TiltStatus;
  readonly source: TiltSource;
  /** The smoothed tilt, -1..1 per axis (x right, y toward the user); also in ctx.input.tilt. */
  readonly value: THREE.Vector2;
}

declare module "../../core/types" {
  interface SystemApis {
    tilt: TiltApi;
  }
}

const DEG = Math.PI / 180;
/** Degrees of tilt for a full swing to ±1. */
const RANGE_DEG = 18;
/** Seconds for the neutral pose to settle to how the phone is held. */
const NEUTRAL_TAU = 5;
const SMOOTH_TAU = 0.12;
const RETURN_TAU = 0.5;
/** No reading for this long and the sensor counts as gone. */
const STALE_S = 1;
/** Listening this long with no reading at all means motion is blocked. */
const SILENT_S = 2;
/** How far a finger can steer the fallback tilt. */
const TOUCH_AMOUNT = 0.6;

const clamp1 = (x: number) => (x < -1 ? -1 : x > 1 ? 1 : x);

export class TiltSystem implements System, TiltApi {
  readonly name = "tilt";
  readonly value = new THREE.Vector2();
  source: TiltSource = "none";
  private ctx!: Ctx;
  private sensor: TiltSensor | null = null;
  private baseX = 0;
  private baseY = 0;
  private based = false;
  private target = new THREE.Vector2();
  private x0 = 0;
  private y0 = 0;

  get status(): TiltStatus {
    return this.sensor?.status ?? "off";
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    ctx.api.provide("tilt", this);
    if (ctx.reduced) return;
    window.addEventListener("pointerdown", this.onPointerDown, { passive: true });
    this.sensor = new TiltSensor((fn) => ctx.input.onGesture(fn));
    // Phones, tablets and touch laptops: the devices that can have the sensor and someone holding them.
    const touchCapable = ctx.input.coarse || (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
    if (touchCapable) this.sensor.start();
  }

  /** The finger's start point for the touch fallback (input.x/y only follow moves). */
  private onPointerDown = (e: PointerEvent) => {
    this.x0 = e.clientX;
    this.y0 = e.clientY;
  };

  update(f: Frame) {
    const ctx = this.ctx;
    const s = this.sensor;
    if (ctx.reduced || !s) return;
    const dt = f.realDt;
    const now = clock();
    const input = f.input;
    let tau = SMOOTH_TAU;
    this.target.set(0, 0);

    if (s.status === "listening" && now - s.lastReading < STALE_S) {
      this.source = "sensor";
      if (!this.based) {
        this.baseX = s.raw.x;
        this.baseY = s.raw.y;
        this.based = true;
      }
      let dx = s.raw.x - this.baseX;
      let dy = s.raw.y - this.baseY;
      // Rolling through vertical swings the angles by about 180°: start over from the new pose.
      if (Math.abs(dx) > 70 || Math.abs(dy) > 70) {
        this.baseX = s.raw.x;
        this.baseY = s.raw.y;
        dx = dy = 0;
      }
      const k = 1 - Math.exp(-dt / NEUTRAL_TAU);
      this.baseX += dx * k;
      this.baseY += dy * k;
      this.target.set(clamp1(dx / RANGE_DEG), clamp1(dy / RANGE_DEG));
    } else {
      this.based = false;
      // Not listening (no sensor, permission pending or refused), readings that stopped, or silence since we began.
      const noMotion = s.status !== "listening" || s.readings > 0 || now - s.listeningSince > SILENT_S;
      const down = input.down && input.touch;
      // Until the finger moves, input.x/y still hold the last touch's position.
      if (input.coarse && noMotion && down && input.dragDistance > 0 && !ctx.api.get("footprints")?.digging) {
        this.source = "touch";
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        this.target.set(clamp1((input.x - this.x0) / (w * 0.5)) * TOUCH_AMOUNT, clamp1((input.y - this.y0) / (h * 0.5)) * TOUCH_AMOUNT);
      } else {
        this.source = "none";
        tau = RETURN_TAU;
      }
    }

    const k = 1 - Math.exp(-dt / tau);
    this.value.x += (this.target.x - this.value.x) * k;
    this.value.y += (this.target.y - this.value.y) * k;
    if (Math.abs(this.value.x) < 1e-4 && this.target.x === 0) this.value.x = 0;
    if (Math.abs(this.value.y) < 1e-4 && this.target.y === 0) this.value.y = 0;
    ctx.input.setTilt(this.value.x, this.value.y);
    const o = ctx.atmosphere.offsets;
    o.sunAzimuth = this.value.x * 2.2 * DEG;
    o.sunElevation = -this.value.y * 0.8 * DEG;
    o.haze = this.value.y * 0.2 + Math.abs(this.value.x) * 0.06;
  }

  dispose() {
    window.removeEventListener("pointerdown", this.onPointerDown);
    this.sensor?.dispose();
    this.sensor = null;
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.input.setTilt(0, 0);
    const o = ctx.atmosphere.offsets;
    o.sunAzimuth = 0;
    o.sunElevation = 0;
    o.haze = 0;
  }
}
