import * as THREE from "three";
import { smoothstep } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import { frameAt, type Ground, type WormPath } from "./path";
import { bodyDetailFor, SPINE_N, taperR, WormBody } from "./wormBody";
import { mouthDetailFor, WormMouth } from "./wormMouth";

/*
 * The detailed worm (#4): the GPU body, the mouth, and the CPU-side readouts other code needs (spine, frames, ring
 * radii, ground height under the spine, head and throat positions).
 *
 * Drive it with a WormPath: set headU (or call advance), then update() once per frame. Every pose is a function of
 * headU and time, so scrubbed sequences (the swallow) can set headU directly and run backwards.
 */

/** Head radius relative to the body radius (the collar's rim). */
export const HEAD_SCALE = 1.045;

export type DetailLevel = 0 | 1 | 2 | 3;

export class DetailedWorm {
  readonly group = new THREE.Group();
  readonly body: WormBody;
  readonly mouth: WormMouth;
  path: WormPath | null = null;
  headU = 0;
  active = false;
  /** Mouth openness shown this frame (after the spring) and the spring's target. */
  open = 0;
  openTarget = 0;
  /** When not null, the mouth follows this value exactly (scrubbed sequences). */
  openDirect: number | null = null;
  /** Petals and teeth closing in toward the lens (the swallow), 0..1. */
  close = 0;
  /** Head sway amount (0 rigid, 1 default). */
  sway = 1;
  /** Spring stiffness (rad/s) and damping ratio for the mouth: underdamped for a weighty overshoot. */
  springW = 5.2;
  springZ = 0.42;

  /* Readouts, refreshed by update(). Spine sample i sits at s = i / (SPINE_N - 1), tail to head. */
  /** Spine sample count (the length of ringRadius; spine holds NR x 3). */
  readonly NR = SPINE_N;
  readonly spine = new Float32Array(SPINE_N * 3);
  readonly spineT = new Float32Array(SPINE_N * 3);
  readonly spineN = new Float32Array(SPINE_N * 3);
  readonly spineB = new Float32Array(SPINE_N * 3);
  readonly ringRadius = new Float32Array(SPINE_N);
  readonly groundY = new Float32Array(SPINE_N);
  readonly headPos = new THREE.Vector3();
  readonly headDir = new THREE.Vector3(0, 1, 0);
  readonly throatPos = new THREE.Vector3();
  headRadius = 18;

  private openVel = 0;
  private P = new THREE.Vector3();
  private T = new THREE.Vector3();
  private N = new THREE.Vector3();
  private B = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  private level: DetailLevel;

  constructor(atmosphere: AtmosphereUniforms, pxScale: { value: number }, level: DetailLevel) {
    this.level = level;
    this.body = new WormBody(atmosphere, bodyDetailFor(level));
    this.mouth = new WormMouth(atmosphere, this.body.uniforms, pxScale, mouthDetailFor(level));
    this.group.add(this.body.mesh, this.mouth.group);
    this.group.visible = false;
  }

  get radius() {
    return this.path?.radius ?? 18;
  }

  setDetail(level: DetailLevel) {
    if (level === this.level) return;
    this.level = level;
    this.body.setDetail(bodyDetailFor(level));
    this.mouth.setDetail(mouthDetailFor(level));
  }

  setFogScale(v: number) {
    this.body.uniforms.uFogScale.value = v;
  }

  start(path: WormPath, headU: number) {
    this.path = path;
    this.headU = headU;
    this.active = true;
    this.group.visible = true;
    this.open = 0;
    this.openVel = 0;
    this.openTarget = 0;
    this.close = 0;
    this.body.uniforms.uR.value = path.radius;
    this.body.uniforms.uBodyLen.value = path.bodyLength;
  }

  stop() {
    this.active = false;
    this.path = null;
    this.group.visible = false;
  }

  /** Speed eases up as it breaks the surface and slows over the top of the arc. */
  speedAt(u: number) {
    const p = this.path;
    if (!p) return 0;
    const R = p.radius;
    const burst = Math.exp(-Math.pow((u - p.uEmerge - R) / (3.5 * R), 2));
    const crest = Math.exp(-Math.pow((u - p.uApex) / (4 * R), 2));
    return p.speed * (1 + 0.55 * burst - 0.3 * crest);
  }

  advance(dt: number) {
    if (this.path) this.headU += this.speedAt(this.headU) * dt;
  }

  /** The mouth schedule for a breach: opens as the head clears the sand, shuts after the top of the arc. */
  breachOpen() {
    const p = this.path;
    if (!p) return 0;
    const R = p.radius;
    const e = p.uEmerge;
    const shut = Math.max(p.uApex, e + 5 * R);
    return smoothstep(e - 0.6 * R, e + 1.6 * R, this.headU) * (1 - smoothstep(shut + 0.5 * R, shut + 4.5 * R, this.headU));
  }

  /** Rebuild the spine and mouth for the current head position. dt drives the mouth spring; time the sway. */
  update(dt: number, time: number, ground: Ground) {
    const path = this.path;
    if (!path) return;
    const R = path.radius;
    const L = path.bodyLength;
    const n = SPINE_N;
    const { P, T, N, B } = this;
    const sp = this.spine;
    const nr = this.spineN;
    // Slow, massive sway of the head: two incommensurate periods, fading in over the front of the body.
    const sw1 = Math.sin(time * 0.53 + 1.3) * 0.22 + Math.sin(time * 0.21) * 0.12;
    const sw2 = Math.sin(time * 0.37 + 0.4) * 0.16;
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1);
      frameAt(path, this.headU - L * (1 - s), P, T, N, B);
      const w = smoothstep(0.68, 1, s);
      const k = w * w * R * this.sway;
      P.addScaledVector(B, sw1 * k).addScaledVector(N, sw2 * k);
      sp[i * 3] = P.x;
      sp[i * 3 + 1] = P.y;
      sp[i * 3 + 2] = P.z;
      nr[i * 3] = N.x;
      nr[i * 3 + 1] = N.y;
      nr[i * 3 + 2] = N.z;
    }
    // Tangents from the swayed centre line; normals re-orthogonalised against them.
    const st = this.spineT;
    const sb = this.spineB;
    const data = this.body.spineData;
    for (let i = 0; i < n; i++) {
      const a = Math.max(i - 1, 0) * 3;
      const b = Math.min(i + 1, n - 1) * 3;
      T.set(sp[b] - sp[a], sp[b + 1] - sp[a + 1], sp[b + 2] - sp[a + 2]).normalize();
      N.set(nr[i * 3], nr[i * 3 + 1], nr[i * 3 + 2]);
      N.addScaledVector(T, -N.dot(T)).normalize();
      B.crossVectors(T, N);
      st[i * 3] = T.x;
      st[i * 3 + 1] = T.y;
      st[i * 3 + 2] = T.z;
      nr[i * 3] = N.x;
      nr[i * 3 + 1] = N.y;
      nr[i * 3 + 2] = N.z;
      sb[i * 3] = B.x;
      sb[i * 3 + 1] = B.y;
      sb[i * 3 + 2] = B.z;
      const x = sp[i * 3];
      const y = sp[i * 3 + 1];
      const z = sp[i * 3 + 2];
      const g = ground(x, z);
      this.groundY[i] = g;
      this.ringRadius[i] = R * taperR(i / (n - 1));
      const o0 = i * 4;
      const o1 = (n + i) * 4;
      const o2 = (2 * n + i) * 4;
      data[o0] = x;
      data[o0 + 1] = y;
      data[o0 + 2] = z;
      data[o0 + 3] = g;
      data[o1] = T.x;
      data[o1 + 1] = T.y;
      data[o1 + 2] = T.z;
      data[o1 + 3] = 1;
      data[o2] = N.x;
      data[o2 + 1] = N.y;
      data[o2 + 2] = N.z;
      data[o2 + 3] = 0;
    }
    this.body.commitSpine();

    // Mouth: an underdamped spring toward the target, or exact when scrubbed.
    if (this.openDirect !== null) {
      this.open = this.openDirect;
      this.openVel = 0;
    } else if (dt > 0) {
      const w = this.springW;
      const acc = w * w * (this.openTarget - this.open) - 2 * this.springZ * w * this.openVel;
      this.openVel += acc * dt;
      this.open = Math.min(Math.max(this.open + this.openVel * dt, -0.05), 1.3);
    }
    const h = (n - 1) * 3;
    this.headPos.set(sp[h], sp[h + 1], sp[h + 2]);
    T.set(st[h], st[h + 1], st[h + 2]);
    N.set(nr[h], nr[h + 1], nr[h + 2]);
    B.set(sb[h], sb[h + 1], sb[h + 2]);
    this.headDir.copy(T);
    const Rh = R * HEAD_SCALE;
    this.headRadius = Rh;
    this.m4.makeBasis(N, B, T).scale(this.tmp.set(Rh, Rh, Rh)).setPosition(this.headPos);
    this.mouth.group.matrix.copy(this.m4);
    this.mouth.group.matrixWorldNeedsUpdate = true;
    this.throatPos.copy(this.headPos).addScaledVector(T, -1.7 * Rh);
    const mu = this.mouth.uniforms;
    (mu.uThroatPos.value as THREE.Vector3).copy(this.throatPos);
    mu.uHeadR.value = Rh;
    mu.uSize.value = Rh * 0.8;
    mu.uClose.value = this.close;
    this.mouth.setOpen(this.open);
  }

  /** A point on the body surface at spine sample i and angle theta (radians), with its outward normal. */
  surfacePoint(i: number, theta: number, outP: THREE.Vector3, outN: THREE.Vector3) {
    const o = i * 3;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    outN.set(this.spineN[o] * c + this.spineB[o] * s, this.spineN[o + 1] * c + this.spineB[o + 1] * s, this.spineN[o + 2] * c + this.spineB[o + 2] * s);
    const r = this.ringRadius[i];
    outP.set(this.spine[o] + outN.x * r, this.spine[o + 1] + outN.y * r, this.spine[o + 2] + outN.z * r);
  }

  dispose() {
    this.body.dispose();
    this.mouth.dispose();
  }
}
