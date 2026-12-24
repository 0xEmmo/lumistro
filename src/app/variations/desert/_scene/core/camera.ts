import * as THREE from "three";
import type { InputState } from "./types";

const DEG = Math.PI / 180;

/** A camera shot. Rotation is Euler YXZ: yaw about +Y (0 looks down -Z), then pitch, then roll. */
export interface CameraPose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  /** Vertical field of view in degrees; 0 means automatic (60 portrait, 52 squarish, 45 wide). */
  fov: number;
}

export type CameraPoseInput = {
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  roll?: number;
  fov?: number;
};

/** Request priorities, lowest to highest. A higher-priority request owns the camera until it is released. */
export const PRIORITY = { scroll: 0, ride: 10, mapFly: 20, cinematic: 30, swallow: 40 } as const;

export interface CameraRequestOptions {
  /** Seconds to blend in from the current shot when this request takes over (default 1). */
  blend?: number;
  /** Take over instantly. On an already-active request, pass it only on the frame of the cut. */
  cut?: boolean;
  /** How much pointer and tilt parallax applies to this shot, 0..1 (default 1). */
  parallax?: number;
}

type Req = { id: string; pose: CameraPose; priority: number; parallax: number; blend: number; cut: boolean; seq: number; tick: number };

const makePose = (): CameraPose => ({ position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 0 });
const copyPose = (out: CameraPose, p: CameraPose) => {
  out.position.copy(p.position);
  out.yaw = p.yaw;
  out.pitch = p.pitch;
  out.roll = p.roll;
  out.fov = p.fov;
  return out;
};
const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/**
 * Owns the camera. Systems request poses by id and priority (scroll path < ride < map fly-to < cinematic < swallow);
 * the highest wins, with a smootherstep blend or a hard cut when the winner changes. On top of the winning shot the
 * director applies pointer/tilt parallax, look-at leans, shake and FOV offsets, then writes the camera once per frame.
 * Never write ctx.camera.camera's transform directly.
 */
export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;
  /** The final pose written this frame. */
  readonly pose: CameraPose = makePose();
  /** The blended shot before parallax, leans and shake. */
  readonly base: CameraPose = makePose();
  autoFov = 45;
  aspect = 1;
  private reqs = new Map<string, Req>();
  private current: Req | null = null;
  private from = makePose();
  private fromParallax = 1;
  private blendT = 1;
  private blendDur = 1;
  private nextBlend = 1;
  private nextCut = false;
  private seq = 0;
  private looks = new Map<string, { target: THREE.Vector3; yaw: number; pitch: number }>();
  private floors = new Map<string, number>();
  private fovOffsets = new Map<string, number>();
  private shakeAmt = 0;
  private par = new THREE.Vector2();
  private parTarget = new THREE.Vector2();
  private started = false;
  private cutListeners = new Set<(id: string) => void>();
  private fovListeners = new Set<(fov: number) => void>();
  private tmp = new THREE.Vector3();
  private tick = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    camera.rotation.order = "YXZ";
  }

  /**
   * Ask for the camera. Call it every frame while the shot is live (the pose is copied): a request that is not
   * renewed before the next resolve is released automatically (blend 1), so a disabled system never holds the
   * camera. Use your system name as the id, or "<name>:<shot>".
   */
  request(id: string, pose: CameraPoseInput, priority: number, opts: CameraRequestOptions = {}) {
    let r = this.reqs.get(id);
    if (!r) {
      r = { id, pose: makePose(), priority, parallax: 1, blend: 1, cut: false, seq: ++this.seq, tick: this.tick };
      this.reqs.set(id, r);
      r.cut = !!opts.cut;
    } else if (opts.cut && this.current === r) {
      // A cut within a live request: snap now.
      this.blendT = 1;
      this.emitCut(id);
    } else if (opts.cut) {
      r.cut = true;
    }
    if (r.priority !== priority) {
      r.priority = priority;
      r.seq = ++this.seq;
    }
    r.tick = this.tick;
    r.blend = opts.blend ?? 1;
    r.parallax = opts.parallax ?? 1;
    r.pose.position.set(pose.position.x, pose.position.y, pose.position.z);
    r.pose.yaw = pose.yaw;
    r.pose.pitch = pose.pitch;
    r.pose.roll = pose.roll ?? 0;
    r.pose.fov = pose.fov ?? 0;
  }

  /** Give the camera back. The next request blends in over `blend` seconds (default 1), or cuts. */
  release(id: string, opts: { blend?: number; cut?: boolean } = {}) {
    const r = this.reqs.get(id);
    if (!r) return;
    this.reqs.delete(id);
    if (this.current === r) {
      this.nextBlend = opts.blend ?? 1;
      this.nextCut = !!opts.cut;
    }
  }

  has(id: string) {
    return this.reqs.has(id);
  }

  /** Drop everything an owner set: requests, leans, shake floors and FOV offsets with id `owner` or `owner:…`. */
  dropOwner(owner: string) {
    const mine = (id: string) => id === owner || id.startsWith(`${owner}:`);
    for (const id of Array.from(this.reqs.keys())) if (mine(id)) this.release(id);
    for (const id of Array.from(this.looks.keys())) if (mine(id)) this.looks.delete(id);
    for (const id of Array.from(this.floors.keys())) if (mine(id)) this.floors.delete(id);
    for (const id of Array.from(this.fovOffsets.keys())) if (mine(id)) this.fovOffsets.delete(id);
  }

  /** The id of the request that owns the camera, or null. */
  get top(): string | null {
    return this.current?.id ?? null;
  }

  /** An impulse: shake jumps to at least `amount` and decays (about 1.7 per second). 1 is a big hit. */
  shake(amount: number) {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** A sustained minimum shake under an owner id (0 removes it). The floor is the max over owners. */
  setShakeFloor(id: string, amount: number) {
    if (amount > 0) this.floors.set(id, amount);
    else this.floors.delete(id);
  }

  /** Lean the shot toward a world point: yaw and pitch move toward it by the given fractions (0 removes it). */
  look(id: string, target: THREE.Vector3, yawWeight: number, pitchWeight: number) {
    if (yawWeight <= 0 && pitchWeight <= 0) {
      this.looks.delete(id);
      return;
    }
    const l = this.looks.get(id);
    if (l) {
      l.target.copy(target);
      l.yaw = yawWeight;
      l.pitch = pitchWeight;
    } else this.looks.set(id, { target: target.clone(), yaw: yawWeight, pitch: pitchWeight });
  }

  /** Add degrees to the field of view under an owner id (0 removes it), e.g. a dolly-zoom punch. */
  setFovOffset(id: string, degrees: number) {
    if (degrees !== 0) this.fovOffsets.set(id, degrees);
    else this.fovOffsets.delete(id);
  }

  /** Called on every hard cut with the id that cut in. */
  onCut(fn: (id: string) => void) {
    this.cutListeners.add(fn);
    return () => {
      this.cutListeners.delete(fn);
    };
  }

  /** Called when the camera's field of view changes (point-sprite scale depends on it). */
  onFov(fn: (fov: number) => void) {
    this.fovListeners.add(fn);
    return () => {
      this.fovListeners.delete(fn);
    };
  }

  setAspect(w: number, h: number) {
    const aspect = w / Math.max(1, h);
    this.aspect = aspect;
    this.autoFov = aspect < 0.8 ? 60 : aspect < 1.25 ? 52 : 45;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Horizontal forward direction of the final pose. */
  forward(out: THREE.Vector3) {
    return out.set(-Math.sin(this.pose.yaw), 0, -Math.cos(this.pose.yaw));
  }

  private emitCut(id: string) {
    for (const l of Array.from(this.cutListeners)) {
      try {
        l(id);
      } catch (err) {
        this.cutListeners.delete(l);
        console.error("[desert] a camera cut listener threw and was removed", err);
      }
    }
  }

  private pickTop(): Req | null {
    let best: Req | null = null;
    for (const r of this.reqs.values()) {
      if (!best || r.priority > best.priority || (r.priority === best.priority && r.seq > best.seq)) best = r;
    }
    return best;
  }

  private effFov(p: CameraPose) {
    return p.fov > 0 ? p.fov : this.autoFov;
  }

  /**
   * Resolve and write the camera. `dt` is scaled time (shake follows slow motion); `realDt` drives parallax smoothing.
   */
  resolve(dt: number, realDt: number, time: number, input: InputState, reduced: boolean) {
    // Requests nobody renewed since the last resolve are released.
    for (const r of Array.from(this.reqs.values())) if (r.tick !== this.tick) this.release(r.id);
    this.tick++;
    const top = this.pickTop();
    if (top !== this.current) {
      const prev = this.current;
      // Still requested: a higher priority took over (use its blend). Gone: it was released (use the release blend).
      const prevAlive = !!prev && this.reqs.get(prev.id) === prev;
      const cut = !this.started || !top || top.cut || (!prevAlive && this.nextCut);
      if (top && !cut) {
        copyPose(this.from, this.base);
        this.fromParallax = prev ? prev.parallax : 1;
        this.blendT = 0;
        this.blendDur = Math.max(0.0001, prevAlive ? top.blend : this.nextBlend);
      } else {
        this.blendT = 1;
        if (top && this.started) this.emitCut(top.id);
      }
      if (top) top.cut = false;
      this.nextCut = false;
      this.nextBlend = 1;
      this.current = top;
    }
    if (!top) return;
    this.started = true;

    const base = this.base;
    let parallax = top.parallax;
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      const f = this.blendT;
      const w = f * f * f * (f * (f * 6 - 15) + 10);
      base.position.lerpVectors(this.from.position, top.pose.position, w);
      base.yaw = this.from.yaw + wrapAngle(top.pose.yaw - this.from.yaw) * w;
      base.pitch = this.from.pitch + (top.pose.pitch - this.from.pitch) * w;
      base.roll = this.from.roll + (top.pose.roll - this.from.roll) * w;
      base.fov = this.from.fov + (this.effFov(top.pose) - this.from.fov) * w;
      parallax = this.fromParallax + (top.parallax - this.fromParallax) * w;
    } else {
      copyPose(base, top.pose);
      base.fov = this.effFov(top.pose);
    }

    const pos = this.pose.position.copy(base.position);
    let yaw = base.yaw;
    let pitch = base.pitch;
    let roll = base.roll;

    // Parallax: the pointer (and device tilt) shifts the view a degree or two.
    this.parTarget.copy(input.parallax).add(input.tilt).clampScalar(-1.5, 1.5);
    this.par.lerp(this.parTarget, 1 - Math.exp(-realDt * 2.5));
    if (!reduced) {
      yaw += -this.par.x * 1.6 * DEG * parallax;
      pitch += -this.par.y * 0.9 * DEG * parallax;
    }

    for (const l of this.looks.values()) {
      const d = this.tmp.copy(l.target).sub(pos);
      const fYaw = Math.atan2(-d.x, -d.z);
      const fPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      yaw += wrapAngle(fYaw - yaw) * l.yaw;
      pitch += (fPitch - pitch) * l.pitch;
    }

    let floor = 0;
    for (const v of this.floors.values()) floor = Math.max(floor, v);
    this.shakeAmt = Math.max(this.shakeAmt * Math.exp(-dt * 1.7), floor);
    const sh = this.shakeAmt;
    if (sh > 0.001) {
      const t = time;
      pos.x += (Math.sin(t * 31) + Math.sin(t * 17.3)) * 0.45 * sh;
      pos.y += (Math.sin(t * 27.1) + Math.sin(t * 13.7)) * 0.35 * sh;
      pitch += Math.sin(t * 23.3) * 0.004 * sh;
      roll += Math.sin(t * 19.7) * 0.006 * sh;
    }

    let fov = base.fov;
    for (const v of this.fovOffsets.values()) fov += v;
    fov = Math.min(Math.max(fov, 10), 120);
    this.pose.yaw = yaw;
    this.pose.pitch = pitch;
    this.pose.roll = roll;
    this.pose.fov = fov;

    const cam = this.camera;
    cam.position.copy(pos);
    cam.rotation.set(pitch, yaw, roll);
    if (Math.abs(cam.fov - fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      for (const l of Array.from(this.fovListeners)) l(fov);
    }
    cam.updateMatrixWorld();
  }
}
