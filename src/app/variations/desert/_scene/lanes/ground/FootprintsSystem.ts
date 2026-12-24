import * as THREE from "three";
import { clock } from "../../core/input";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { digRadius, printLength, TUNE } from "./config";
import { DigPath } from "./dig";
import { kickDig, kickStep } from "./grains";
import { pressFootprint, pressTrench } from "./prints";
import { StrideEmitter, type Step } from "./stride";

/*
 * #12 Footprints and digging (L2).
 * - Moving the pointer over open sand leaves footprints at stride intervals, alternating feet, oriented along the
 *   direction of travel. The ground's wind fill slowly erases them.
 * - Mouse or pen: press and drag to dig a trench, throwing sand. A click without a drag still plants a thumper (the
 *   thumper system ignores dragged clicks).
 * - Touch: a sideways swipe leaves footprints (vertical swipes still scroll the page); hold still for a moment, then
 *   drag, to dig. While a touch dig is live the page does not scroll.
 * - The pace: a beat for every stretch of pointer travel on screen while walking, the walker's cadence for the hunt.
 *   Prints are spaced on the ground, so their timing changes with depth and across dune edges; the beat does not,
 *   which makes "keep a steady pace" mean a steady hand.
 */

export interface FootprintsApi {
  /** Every footstep pressed, synchronously. `time` is on the performance clock (core/input clock()). The object is reused. */
  onStep(fn: (s: Readonly<Step>) => void): () => void;
  /** The pointer is digging right now. */
  readonly digging: boolean;
  /** Clock time of the last footstep, or -Infinity. */
  readonly lastStep: number;
  /** The walking pace: a beat per stretch of pointer travel over the sand (about an eighth of the viewport's short side). */
  onBeat(fn: (time: number) => void): () => void;
}

declare module "../../core/types" {
  interface SystemApis {
    footprints: FootprintsApi;
  }
}

/** A touch counts as held still while it stays within this many CSS px of where it went down. */
const HOLD_SLOP_PX = 10;
/** Most trench segments pressed per frame. */
const MAX_DIG_PER_FRAME = 6;
/** Pointer travel per pace beat: this fraction of the viewport's short side, within the px bounds. */
const PACE_FRACTION = 0.12;
const PACE_MIN_PX = 40;
const PACE_MAX_PX = 110;
/** A pointer move longer than this (CSS px, one frame) is a jump, not walking. */
const PACE_JUMP_PX = 260;

export class FootprintsSystem implements System, FootprintsApi {
  readonly name = "footprints";
  digging = false;
  lastStep = -Infinity;
  private ctx!: Ctx;
  private q!: QualityBudget;
  private stride = new StrideEmitter();
  private dig = new DigPath();
  private listeners = new Set<(s: Readonly<Step>) => void>();
  private beatListeners = new Set<(time: number) => void>();
  private paceOk = false;
  private paceX = 0;
  private paceY = 0;
  private paceT = 0;
  private paceAcc = 0;
  private wasDown = false;
  private downAt = 0;
  private downCanvas = false;
  private downTouch = false;
  private armed = false;
  private prevTouchAction: string | null = null;
  /** Where the latest press went down (client px): input.x/y only follow moves, and a held finger doesn't move. */
  private pressX = 0;
  private pressY = 0;
  private hit = new THREE.Vector3();

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    ctx.api.provide("footprints", this);
    if (ctx.reduced) return;
    // Sideways swipes walk on the sand; vertical swipes still scroll and pinch still zooms.
    this.prevTouchAction = ctx.canvas.style.touchAction;
    ctx.canvas.style.touchAction = "pan-y pinch-zoom";
    ctx.canvas.addEventListener("touchmove", this.onTouchMove, { passive: false });
    ctx.canvas.addEventListener("pointerdown", this.onPointerDown, { passive: true });
  }

  private onPointerDown = (e: PointerEvent) => {
    this.pressX = e.clientX;
    this.pressY = e.clientY;
  };

  onStep(fn: (s: Readonly<Step>) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  onBeat(fn: (time: number) => void) {
    this.beatListeners.add(fn);
    return () => {
      this.beatListeners.delete(fn);
    };
  }

  setQuality(q: QualityBudget) {
    this.q = q;
    // The field may have been rebuilt at a new texel size: start the next stride and trench afresh.
    this.stride.reset();
    this.dig.reset();
  }

  /** Keeps a touch dig from scrolling the page. */
  private onTouchMove = (e: TouchEvent) => {
    if (this.armed && e.cancelable) e.preventDefault();
  };

  update(f: Frame) {
    const ctx = this.ctx;
    if (ctx.reduced) return;
    const input = f.input;
    const now = clock();

    if (input.down && !this.wasDown) {
      this.downAt = now;
      this.downCanvas = input.overCanvas;
      this.downTouch = input.touch;
      this.armed = false;
      // A new touch starts somewhere else: no stride or pace carries over from the last one.
      if (input.touch) {
        this.stride.reset();
        this.paceOk = false;
      }
    } else if (!input.down && this.wasDown) {
      this.armed = false;
      this.dig.reset();
      this.stride.reset();
      this.paceOk = false;
    }
    this.wasDown = input.down;

    // Touch: hold still, then drag, to dig.
    if (input.down && this.downTouch && this.downCanvas && !this.armed && now - this.downAt > TUNE.touchHold && input.dragDistance < HOLD_SLOP_PX) {
      this.armed = true;
      this.signalArmed();
    }
    const digging = input.down && this.downCanvas && (this.downTouch ? this.armed : input.dragging);
    if (digging !== this.digging) {
      this.digging = digging;
      this.dig.reset();
      this.stride.reset();
      this.paceOk = false;
    }
    if (!input.moved) return;

    const ground = ctx.ground;
    const w = input.world;
    const onSand = input.inside && input.overCanvas && input.worldValid && ground.contains(w.x, w.z);
    if (!onSand) {
      this.stride.reset();
      this.dig.reset();
      this.paceOk = false;
      return;
    }
    if (!digging) this.pace(input.x, input.y, input.lastMoveTime);
    const cam = ctx.camera.camera.position;
    const texel = ground.texel;

    if (digging) {
      const R = digRadius(Math.hypot(w.x - cam.x, w.z - cam.z), texel);
      const scale = this.q.particleScale;
      this.dig.feed(w.x, w.z, R, TUNE.digSpacing, MAX_DIG_PER_FRAME, (x, z, angle) => {
        pressTrench(ground, x, z, angle, R, TUNE.digStrength);
        kickDig(ctx.sand, f.time, x, ground.height(x, z), z, angle, R, TUNE.digGrains, scale);
      });
      return;
    }

    const o = this.stride.opts;
    o.stride = TUNE.stride;
    o.lateral = TUNE.lateral;
    o.toeOut = TUNE.toeOut;
    this.stride.feed(w.x, w.z, cam.x, cam.z, input.lastMoveTime, this.sizeAt, this.onStride);
  }

  private sizeAt = (dist: number) => printLength(dist, this.ctx.ground.texel);

  private onStride = (s: Step) => {
    const ctx = this.ctx;
    const ground = ctx.ground;
    pressFootprint(ground, s.x, s.z, s.angle, s.length, s.foot, TUNE.printDepth, TUNE.printStyle);
    kickStep(ctx.sand, ctx.time.time, s.x, ground.height(s.x, s.z), s.z, s.heading, s.length, this.q.particleScale);
    this.lastStep = s.time;
    for (const l of this.listeners) l(s);
  };

  /** Beats along the pointer's screen path, timed by where in this move each falls. */
  private pace(x: number, y: number, t: number) {
    if (!this.paceOk) {
      this.paceOk = true;
      this.paceX = x;
      this.paceY = y;
      this.paceT = t;
      this.paceAcc = 0;
      return;
    }
    const d = Math.hypot(x - this.paceX, y - this.paceY);
    const dt = t - this.paceT;
    this.paceX = x;
    this.paceY = y;
    this.paceT = t;
    if (d > PACE_JUMP_PX || dt <= 0) {
      this.paceAcc = 0;
      return;
    }
    const every = Math.min(Math.max(Math.min(window.innerWidth, window.innerHeight) * PACE_FRACTION, PACE_MIN_PX), PACE_MAX_PX);
    const t0 = t - dt;
    let rem = every - this.paceAcc;
    let pos = 0;
    while (pos + rem <= d) {
      pos += rem;
      rem = every;
      const bt = t0 + (dt * pos) / d;
      for (const l of this.beatListeners) l(bt);
    }
    this.paceAcc = every - rem + (d - pos);
  }

  /** A little spray where the finger is, so a touch user knows the next drag digs. */
  private signalArmed() {
    const ctx = this.ctx;
    const w = this.hit;
    if (!ctx.input.pick(this.pressX, this.pressY, w) || !ctx.ground.contains(w.x, w.z)) return;
    const cam = ctx.camera.camera.position;
    const R = digRadius(Math.hypot(w.x - cam.x, w.z - cam.z), ctx.ground.texel);
    pressTrench(ctx.ground, w.x, w.z, 0, R * 0.8, TUNE.digStrength * 0.6);
    kickDig(ctx.sand, ctx.time.time, w.x, ctx.ground.height(w.x, w.z), w.z, 0, R, TUNE.digGrains * 2, this.q.particleScale);
  }

  dispose() {
    this.listeners.clear();
    this.beatListeners.clear();
    const ctx = this.ctx;
    if (!ctx || ctx.reduced) return;
    ctx.canvas.removeEventListener("touchmove", this.onTouchMove);
    ctx.canvas.removeEventListener("pointerdown", this.onPointerDown);
    if (this.prevTouchAction !== null) ctx.canvas.style.touchAction = this.prevTouchAction;
  }
}
