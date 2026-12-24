import * as THREE from "three";
import type { ClickInfo, InputState } from "./types";

/** Pointer travel (CSS px) between down and up beyond which a press is a drag, not a click. */
export const DRAG_PX = 8;

type ClickListener = (c: ClickInfo) => void;
type GestureListener = (e: Event) => void;

const editable = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
};

/** Seconds on the performance clock, the timebase of every input timestamp. */
export const clock = () => performance.now() / 1000;

/**
 * Pointer, keys, clicks and tilt, read once per frame through `f.input`. Timestamps (`lastMoveTime`, click `time`)
 * are seconds on the performance clock: compare them with `clock()`.
 *
 * Two kinds of listeners for things that must happen inside the browser's user gesture:
 * - onClick(fn): every click (canvas or page), synchronously, with the same ClickInfo that lands in `f.input.clicks`;
 * - onGesture(fn): every trusted click, touchend and keydown, synchronously. Use it to resume audio or to ask for
 *   motion-sensor permission on iOS. It fires often: make the listener idempotent.
 */
export class InputService implements InputState {
  x = -1;
  y = -1;
  readonly ndc = new THREE.Vector2();
  readonly parallax = new THREE.Vector2();
  inside = false;
  overCanvas = false;
  down = false;
  dragging = false;
  dragDistance = 0;
  readonly velocity = new THREE.Vector2();
  speed = 0;
  lastMoveTime = -1;
  moved = false;
  clicks: ClickInfo[] = [];
  space = false;
  readonly keys = new Set<string>();
  touch = false;
  readonly coarse: boolean;
  readonly tilt = new THREE.Vector2();

  private canvas: HTMLCanvasElement;
  private camera: THREE.Camera;
  private height: (x: number, z: number) => number;
  private frameRef: { frame: number };
  private pending: ClickInfo[] = [];
  private spare: ClickInfo[] = [];
  private downX = 0;
  private downY = 0;
  private movedSinceFrame = false;
  private lastEvtX = 0;
  private lastEvtY = 0;
  private lastEvtT = -1;
  private worldPoint = new THREE.Vector3();
  private worldOk = false;
  private worldFrame = -1;
  private ray = new THREE.Raycaster();
  private v2 = new THREE.Vector2();
  private p = new THREE.Vector3();
  private clickListeners = new Set<ClickListener>();
  private gestureListeners = new Set<GestureListener>();

  constructor(canvas: HTMLCanvasElement, camera: THREE.Camera, height: (x: number, z: number) => number, frameRef: { frame: number }) {
    this.canvas = canvas;
    this.camera = camera;
    this.height = height;
    this.frameRef = frameRef;
    this.coarse = matchMedia("(pointer: coarse)").matches;
    window.addEventListener("pointermove", this.onMove, { passive: true });
    window.addEventListener("pointerdown", this.onDown, { passive: true });
    window.addEventListener("pointerup", this.onUp, { passive: true });
    window.addEventListener("pointercancel", this.onUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", this.onLeave, { passive: true });
    window.addEventListener("click", this.onClickEvt, { capture: true });
    window.addEventListener("touchend", this.onGestureEvt, { capture: true, passive: true });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  /* ------------------------------------------------------------- listeners */

  onClick(fn: ClickListener) {
    this.clickListeners.add(fn);
    return () => {
      this.clickListeners.delete(fn);
    };
  }

  onGesture(fn: GestureListener) {
    this.gestureListeners.add(fn);
    return () => {
      this.gestureListeners.delete(fn);
    };
  }

  /** Written by the tilt system: -1..1 per axis. */
  setTilt(x: number, y: number) {
    this.tilt.set(x, y);
  }

  private onMove = (e: PointerEvent) => {
    this.x = e.clientX;
    this.y = e.clientY;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.ndc.set((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1);
    this.parallax.set((e.clientX / w) * 2 - 1, (e.clientY / h) * 2 - 1);
    this.inside = true;
    this.overCanvas = e.target === this.canvas;
    this.touch = e.pointerType === "touch";
    const t = clock();
    if (this.lastEvtT >= 0) {
      const dt = Math.max(t - this.lastEvtT, 1 / 240);
      const k = Math.min(1, dt * 18);
      this.velocity.x += ((e.clientX - this.lastEvtX) / dt - this.velocity.x) * k;
      this.velocity.y += ((e.clientY - this.lastEvtY) / dt - this.velocity.y) * k;
      this.speed = this.velocity.length();
    }
    this.lastEvtX = e.clientX;
    this.lastEvtY = e.clientY;
    this.lastEvtT = t;
    this.lastMoveTime = t;
    this.movedSinceFrame = true;
    if (this.down) {
      this.dragDistance = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
      if (this.dragDistance > DRAG_PX) this.dragging = true;
    }
  };

  private onDown = (e: PointerEvent) => {
    this.down = true;
    this.dragging = false;
    this.dragDistance = 0;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.touch = e.pointerType === "touch";
    this.overCanvas = e.target === this.canvas;
  };

  private onUp = () => {
    this.down = false;
    this.dragging = false;
  };

  private onLeave = () => {
    this.inside = false;
  };

  private onClickEvt = (e: MouseEvent) => {
    if (!e.isTrusted) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const info: ClickInfo = {
      x: e.clientX,
      y: e.clientY,
      ndcX: (e.clientX / w) * 2 - 1,
      ndcY: -(e.clientY / h) * 2 + 1,
      time: clock(),
      button: e.button,
      dragged: Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > DRAG_PX,
      touch: this.touch,
      onCanvas: e.target === this.canvas,
    };
    if (this.pending.length < 32) this.pending.push(info);
    for (const l of Array.from(this.clickListeners)) {
      try {
        l(info);
      } catch (err) {
        this.clickListeners.delete(l);
        console.error("[desert] a click listener threw and was removed", err);
      }
    }
    this.gesture(e);
  };

  private onGestureEvt = (e: Event) => {
    if (e.isTrusted) this.gesture(e);
  };

  private gesture(e: Event) {
    for (const l of Array.from(this.gestureListeners)) {
      try {
        l(e);
      } catch (err) {
        this.gestureListeners.delete(l);
        console.error("[desert] a gesture listener threw and was removed", err);
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (e.code === "Space" && !editable(e.target)) this.space = true;
    if (!e.repeat && e.isTrusted) this.gesture(e);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === "Space") this.space = false;
  };

  private onBlur = () => {
    this.keys.clear();
    this.space = false;
    this.down = false;
    this.dragging = false;
  };

  /* --------------------------------------------------------------- frame */

  /** Called by the orchestrator before systems update. */
  beginFrame() {
    const t = this.clicks;
    this.clicks = this.pending;
    this.pending = this.spare;
    this.spare = t;
    this.spare.length = 0;
    this.moved = this.movedSinceFrame;
    this.movedSinceFrame = false;
    if (this.lastEvtT >= 0 && clock() - this.lastEvtT > 0.08) {
      this.velocity.multiplyScalar(0.8);
      this.speed = this.velocity.length();
    }
  }

  /** Where the pointer meets the dunes, computed once per frame on first read. */
  get world(): THREE.Vector3 {
    this.updateWorld();
    return this.worldPoint;
  }

  get worldValid(): boolean {
    this.updateWorld();
    return this.worldOk;
  }

  private updateWorld() {
    const f = this.frameRef.frame;
    if (this.worldFrame === f) return;
    this.worldFrame = f;
    this.worldOk = this.x >= 0 && this.inside && this.pick(this.x, this.y, this.worldPoint);
  }

  /**
   * March a ray from the camera through a client-pixel position to the static dune surface.
   * Returns false when it misses (sky). Excludes ground-field stamps and the worm's disturbance.
   */
  pick(clientX: number, clientY: number, out: THREE.Vector3): boolean {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    this.v2.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.v2, this.camera);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    if (d.y >= 0 && o.y > 140) return false;
    const p = this.p;
    const h = this.height;
    let t = 2;
    let prev = 0;
    for (let i = 0; i < 500 && t < 2600; i++) {
      p.copy(o).addScaledVector(d, t);
      if (p.y < h(p.x, p.z)) {
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 18; k++) {
          const mid = (lo + hi) / 2;
          p.copy(o).addScaledVector(d, mid);
          if (p.y < h(p.x, p.z)) hi = mid;
          else lo = mid;
        }
        out.copy(p);
        return true;
      }
      prev = t;
      t += Math.max(1.5, t * 0.02);
    }
    return false;
  }

  dispose() {
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    document.documentElement.removeEventListener("pointerleave", this.onLeave);
    window.removeEventListener("click", this.onClickEvt, { capture: true });
    window.removeEventListener("touchend", this.onGestureEvt, { capture: true });
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.clickListeners.clear();
    this.gestureListeners.clear();
  }
}
