import * as THREE from "three";
import { clamp, DEG, lerp, smoothstep } from "../../common";
import { PRIORITY } from "../../core/camera";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { LINES } from "./captions";
import { DetailedWorm } from "./detailedWorm";
import { buildPath, type Ground, type WormPath } from "./path";
import { SwallowPass } from "./swallowPass";
import { WormSand } from "./wormSand";

/*
 * Swallowed (L1, #2): the scroll zone between the hero and Experience, scrubbed and reversible. Every pose is a
 * function of scroll position:
 *   pre-roll (hero leaving)  the ground shudders, sand slumps into a widening crater ahead, the hero text fades
 *   pinned 0.00-0.30         the camera slides down into the pit; the worm bursts out of its floor and rears up
 *   pinned 0.30-0.56         looking straight up into the open mouth as it comes down: petals, teeth, throat glow
 *   pinned 0.56-0.80         petals and teeth close over the lens and the light dies to black (the light changes here)
 *   pinned 0.80-1.00         light blooms out of the centre and the camera comes out into the noon vista
 *   post-roll                Experience fades in as it rises into view
 * Emits swallowStart / swallowEnd. The crater is analytic (ground.features uHole2 + a negative uMound, borrowed while
 * the worm is idle), so scrolling back closes it again. Reduced motion: a plain crossfade of hero and Experience.
 */

const ID = "swallow";
const UP = new THREE.Vector3(0, 1, 0);
/** Crater radius (the pit's shape parameter, see terrain holeH) and the swallow worm's body radius. */
const CRATER_R = 46;
const WORM_R = 20;

/** The terrain's hole profile (terrain.ts holeH), for placing things on the crater. */
function holeH(r: number, R: number, amount: number) {
  const rim = R * 0.42 * Math.exp(-Math.pow((r - R * 1.25) / (R * 0.6), 2));
  const pit = R * 0.9 * Math.exp(-Math.pow(r / (R * 0.95), 4));
  return amount * (rim - pit);
}

export class SwallowSystem implements System {
  readonly name = "swallow";
  /** Scroll measures (read by the lab): pre-roll, pinned, post-roll. */
  pre = 0;
  pin = 0;
  post = 0;
  engaged = false;
  private ctx!: Ctx;
  private q!: QualityBudget;
  private worm: DetailedWorm | null = null;
  private sand: WormSand | null = null;
  private pass: SwallowPass | null = null;
  private path: WormPath | null = null;
  private keyX = Number.NaN;
  private keyZ = Number.NaN;
  private C = new THREE.Vector3();
  private E = new THREE.Vector3();
  private A = new THREE.Vector3();
  private B = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private uE = 0;
  private uApex = 0;
  private uOver = 0;
  private uCam = 0;
  private amount = 0;
  private burst = false;
  private captioned = false;
  private holding = false;
  /** Which shot the camera is in ("" before the first request): a cut only when it changes. */
  private camShot: "" | "pit" | "vista" = "";
  private camPos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private v = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private pose = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, fov: 0 };
  private crater: Ground = (x, z) => this.ctx.ground.height(x, z) + this.craterAt(x, z, 1);
  private unsubs: (() => void)[] = [];

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    if (ctx.reduced) {
      window.addEventListener("scroll", this.onReducedScroll, { passive: true });
      this.unsubs.push(() => window.removeEventListener("scroll", this.onReducedScroll));
      this.onReducedScroll();
      return;
    }
    this.worm = new DetailedWorm(ctx.atmosphere.uniforms, ctx.view.uPxScale, this.q.level);
    this.worm.setFogScale(0.6);
    this.sand = new WormSand(ctx.atmosphere.uniforms, [1, 2, 3, 3][this.q.level]);
    this.pass = new SwallowPass(ctx.post);
    ctx.scene.add(this.worm.group, this.sand.group);
  }

  setQuality(q: QualityBudget) {
    this.q = q;
    this.worm?.setDetail(q.level);
  }

  /** Crater depth offset at a point for an opening amount (pit + a wide slump). */
  private craterAt(x: number, z: number, amount: number) {
    const r = Math.hypot(x - this.C.x, z - this.C.z);
    return holeH(r, CRATER_R, amount) - 9 * amount * Math.exp(-(r * r) / (2 * 80 * 80));
  }

  /** Lay out the crater, the camera's marks and the worm's path from the hero shot. */
  private layout() {
    const sp = this.ctx.api.get("scrollPath");
    const key = sp?.keys[0];
    if (!key) return false;
    if (this.path && key.pos.x === this.keyX && key.pos.z === this.keyZ) return true;
    this.keyX = key.pos.x;
    this.keyZ = key.pos.z;
    const g = this.ctx.ground.height;
    const f = this.fwd.set(-Math.sin(key.yaw), 0, -Math.cos(key.yaw));
    const C = this.C.set(key.pos.x + f.x * 100, 0, key.pos.z + f.z * 100);
    C.y = g(C.x, C.z);
    // The worm comes up out of the far side of the pit; the camera ends on the near side, low in the pit.
    const E = this.E.copy(C).addScaledVector(f, CRATER_R * 0.4);
    E.y = this.crater(E.x, E.z);
    const B = this.B.copy(C).addScaledVector(f, -CRATER_R * 0.47);
    B.y = this.crater(B.x, B.z) + 3;
    // Over the near lip, high enough to look down into the pit as it opens.
    const A = this.A.copy(C).addScaledVector(f, -CRATER_R * 1.1);
    A.y = Math.max(g(A.x, A.z), this.crater(A.x, A.z)) + 30;
    const R = WORM_R;
    const mid = this.v.copy(E).lerp(B, 0.45);
    const pts = [
      E.clone().addScaledVector(UP, -R * 9),
      E.clone().addScaledVector(UP, -R * 3),
      E.clone().addScaledVector(UP, R * 0.4),
      E.clone().addScaledVector(UP, R * 3.4).addScaledVector(f, -R * 0.4),
      new THREE.Vector3(mid.x, E.y + R * 5.4, mid.z),
      B.clone().addScaledVector(UP, R * 3.3),
      B.clone().addScaledVector(UP, -R * 0.4),
      B.clone().addScaledVector(UP, -R * 5),
    ];
    const path = buildPath(pts, R, R * 17, 70, this.crater);
    this.path = path;
    this.uE = path.uEmerge;
    this.uApex = this.nearest(path, pts[4]);
    this.uOver = this.nearest(path, pts[5]);
    this.uCam = this.nearest(path, B);
    return true;
  }

  /** Arc length of the path sample nearest a point. */
  private nearest(path: WormPath, p: THREE.Vector3) {
    const pts = path.points;
    const n = pts.length / 3;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const d = (pts[i * 3] - p.x) ** 2 + (pts[i * 3 + 1] - p.y) ** 2 + (pts[i * 3 + 2] - p.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return (best / (n - 1)) * path.length;
  }

  /** Scroll measures from the zone: pre-roll as it rises to the top, pinned, then post-roll as Experience comes in. */
  private measure(y: number, vh: number) {
    const z = this.ctx.scroll.sections.swallow;
    if (!z.el || z.height <= 0) return false;
    this.pre = clamp((y - (z.top - vh)) / vh, 0, 1);
    this.pin = clamp((y - z.top) / Math.max(1, z.height - vh), 0, 1);
    this.post = clamp((y - (z.top + z.height - vh)) / (vh * 0.8), 0, 1);
    return true;
  }

  private fades() {
    const dom = this.ctx.dom;
    dom.setFade(ID, "hero", 1 - smoothstep(0.1, 0.8, this.pre));
    const exp = this.pin < 0.5 ? 1 : this.pin < 1 ? 0 : smoothstep(0, 0.7, this.post);
    dom.setFade(ID, "experience", exp);
  }

  private onReducedScroll = () => {
    if (!this.measure(window.scrollY, Math.max(1, window.innerHeight))) return;
    this.fades();
  };

  private setEngaged(on: boolean) {
    if (on === this.engaged) return;
    this.engaged = on;
    this.ctx.events.emit(on ? "swallowStart" : "swallowEnd");
  }

  update(f: Frame) {
    const ctx = this.ctx;
    if (ctx.reduced) return;
    const s = f.scroll;
    if (!this.measure(s.y, s.vh) || !this.layout()) return;
    const { pre, pin, post } = this;
    this.fades();
    const active = pre > 0.001 && post < 1;
    this.setEngaged(pre > 0.5 && pin < 1);
    if (!active) {
      this.idle();
      return;
    }
    this.holding = true;
    if (pre > 0.5 && !this.captioned) {
      this.captioned = true;
      ctx.bus.caption.set(LINES.swallow);
    }
    if (pre < 0.2 && this.captioned) {
      this.captioned = false;
      if (ctx.bus.caption.get() === LINES.swallow) ctx.bus.caption.set("");
    }
    if (pin > 0.2 && ctx.bus.caption.get() === LINES.swallow) ctx.bus.caption.set("");

    // The crater opens through the pre-roll and is full by the time the camera slides in.
    const amount = smoothstep(0, 1, pre) * 0.85 + 0.15 * smoothstep(0, 0.06, pin);
    this.amount = amount;
    const feat = ctx.ground.features;
    feat.uHole2.value.set(this.C.x, this.C.z, CRATER_R, amount);
    feat.uMound.value.set(this.C.x, this.C.z, 80, -9 * amount);

    this.updateWorm(f);
    this.updateCamera();
    this.updateFx(f);
  }

  /** Out of the zone: give back the camera, the crater, the shake and the light. */
  private idle() {
    if (!this.holding) return;
    this.holding = false;
    const ctx = this.ctx;
    ctx.camera.release(ID, { blend: 0.8 });
    this.camShot = "";
    ctx.camera.setShakeFloor(ID, 0);
    const feat = ctx.ground.features;
    if (feat.uHole2.value.x === this.C.x && feat.uHole2.value.y === this.C.z) feat.uHole2.value.w = 0;
    if (feat.uMound.value.x === this.C.x && feat.uMound.value.y === this.C.z) feat.uMound.value.w = 0;
    this.worm?.stop();
    this.sand?.hide();
    this.pass?.set(0, 0, 0);
    ctx.post.requestBloom(ID, 0);
    ctx.audio.rumble(0, 60);
    if (this.post >= 1) this.burst = false;
  }

  private updateWorm(f: Frame) {
    const worm = this.worm;
    const path = this.path;
    if (!worm || !path) return;
    const pin = this.pin;
    if (pin <= 0 || pin >= 0.8) {
      if (worm.active) worm.stop();
      return;
    }
    if (!worm.active || worm.path !== path) worm.start(path, this.uE - WORM_R * 2);
    const R = WORM_R;
    // Head position along the path, keyed to the scroll.
    let u: number;
    if (pin < 0.09) u = lerp(this.uE - R * 2.2, this.uE + R * 0.3, smoothstep(0.01, 0.09, pin));
    else if (pin < 0.3) u = lerp(this.uE + R * 0.3, this.uApex, smoothstep(0.09, 0.3, pin));
    else if (pin < 0.5) u = lerp(this.uApex, this.uOver, smoothstep(0.3, 0.5, pin));
    else u = lerp(this.uOver, this.uCam + R * 0.6, smoothstep(0.5, 0.7, pin));
    worm.headU = u;
    // The mouth flowers open as it rears up (a little overshoot), then shuts over the lens.
    const open = smoothstep(0.08, 0.2, pin);
    worm.openDirect = open * (1 + 0.12 * Math.sin(Math.PI * smoothstep(0.12, 0.3, pin)));
    worm.close = smoothstep(0.55, 0.7, pin);
    worm.sway = 0.5;
    worm.update(f.dt, f.time, this.crater);
  }

  private updateCamera() {
    const ctx = this.ctx;
    const sp = ctx.api.get("scrollPath");
    if (!sp) return;
    const { pre, pin } = this;
    const scroll = sp.pose;
    const pose = this.pose;
    const P = this.camPos;
    const L = this.look;
    let fov = 0;

    if (pin >= 0.8) {
      // Out into the noon vista: the scroll shot, arriving from a little behind and below.
      const e = smoothstep(0.8, 1, pin);
      const k = 1 - e;
      P.copy(scroll.position).addScaledVector(this.v.set(-Math.sin(scroll.yaw), 0, -Math.cos(scroll.yaw)), -26 * k);
      P.y -= 5 * k;
      pose.position.copy(P);
      pose.yaw = scroll.yaw;
      pose.pitch = scroll.pitch + 6 * DEG * k;
      pose.fov = 0;
      ctx.camera.request(ID, pose, PRIORITY.swallow, { cut: this.camShot !== "vista", parallax: e });
      this.camShot = "vista";
      return;
    }

    // Down into the pit: from the scroll shot to the rim, then down the slope.
    const toRim = smoothstep(0, 1, pre);
    P.copy(scroll.position).lerp(this.A, toRim);
    if (pin > 0) P.lerp(this.B, smoothstep(0, 0.26, pin));
    const floor = this.crater(P.x, P.z) * smoothstep(0, 0.06, pin) + ctx.ground.height(P.x, P.z) * (1 - smoothstep(0, 0.06, pin));
    P.y = Math.max(P.y, floor + 2.5);

    // Look into the crater, then follow the head up and over, then straight up the throat.
    const worm = this.worm;
    const floorC = this.v.copy(this.E);
    if (worm?.active && pin > 0.04) {
      const throat = worm.throatPos;
      const k = smoothstep(0.04, 0.14, pin);
      L.copy(floorC).lerp(throat, k);
      fov = lerp(ctx.camera.autoFov, 64, smoothstep(0.2, 0.45, pin));
    } else {
      L.copy(floorC);
    }
    const dx = L.x - P.x;
    const dz = L.z - P.z;
    let yaw = Math.atan2(-dx, -dz);
    let pitch = Math.atan2(L.y - P.y, Math.hypot(dx, dz));
    // Blend in from the scroll shot through the first part of the pre-roll.
    const w = smoothstep(0, 0.5, pre);
    yaw = scroll.yaw + wrap(yaw - scroll.yaw) * w;
    pitch = lerp(scroll.pitch, Math.min(pitch, 82 * DEG), w);
    pose.position.copy(P);
    pose.yaw = yaw;
    pose.pitch = pitch;
    pose.fov = fov;
    ctx.camera.request(ID, pose, PRIORITY.swallow, { cut: this.camShot !== "pit", parallax: 1 - w * 0.8 });
    this.camShot = "pit";
  }

  private updateFx(f: Frame) {
    const ctx = this.ctx;
    const { pre, pin } = this;
    // Shudder and rumble, peaking as it breaks out of the pit floor.
    const shake = 0.06 + 0.22 * smoothstep(0, 1, pre) + 0.25 * smoothstep(0.02, 0.1, pin) * (1 - smoothstep(0.35, 0.6, pin));
    ctx.camera.setShakeFloor(ID, pin < 0.7 ? shake : 0);
    ctx.audio.rumble(pin < 0.7 ? 0.3 + 0.6 * pre : 0, 70 + 120 * pre);
    if (!this.burst && pin > 0.08 && pin < 0.3) {
      this.burst = true;
      ctx.camera.shake(1.2);
      ctx.audio.roar(1);
      this.sand?.burst(ctx.sand, this.E, WORM_R, 0.8, 1, f.time, this.q.particleScale);
    }
    if (pin < 0.03) this.burst = false;

    // Sand slumping off the rim into the pit while it opens.
    const sand = ctx.sand;
    if (f.dt > 0 && pre > 0.05 && pin < 0.5) {
      const rate = 260 * this.q.particleScale * (pre * (1 - smoothstep(0.2, 0.5, pin)));
      const n = Math.floor(rate * f.dt + Math.random());
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = CRATER_R * (1.05 + Math.random() * 0.35);
        const x = this.C.x + Math.cos(a) * r;
        const z = this.C.z + Math.sin(a) * r;
        const y = ctx.ground.height(x, z) + this.craterAt(x, z, this.amount) + 0.5;
        const sp = 4 + Math.random() * 6;
        const dust = Math.random() < 0.3;
        sand.emit(f.time - Math.random() * f.dt, x, y, z, -Math.cos(a) * sp, -2 - Math.random() * 3, -Math.sin(a) * sp, dust ? 4 + Math.random() * 3 : 1.6 + Math.random(), dust ? 6 + Math.random() * 8 : 0.4 + Math.random() * 0.5, dust ? 1 : 0, dust ? 0.6 : 0.3, dust ? 0.6 : 0.9);
      }
    }

    // Sand off the body.
    const worm = this.worm;
    if (worm?.active && this.sand) {
      const yaw = ctx.camera.pose.yaw;
      this.camRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
      this.sand.update(worm, this.crater, this.camRight, ctx.camera.camera.position);
      if (pin > 0.09 && pin < 0.6) this.sand.emit(worm, ctx.sand, this.crater, f.time, f.dt, this.q.particleScale * 0.22, false);
    } else {
      this.sand?.hide();
    }

    // The light: closing over the lens, black, then blooming out of the centre.
    const close = smoothstep(0.56, 0.7, pin);
    const open = pin >= 0.8 ? smoothstep(0.8, 0.98, pin) : 0;
    const flash = pin >= 0.8 ? smoothstep(0.8, 0.82, pin) * (1 - smoothstep(0.82, 0.93, pin)) : 0;
    this.pass?.set(close, open, flash);
    ctx.post.requestBloom(ID, flash > 0.01 ? 0.7 : 0, 1.2);
  }

  dispose() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    const ctx = this.ctx;
    if (!ctx) return;
    this.idle();
    this.setEngaged(false);
    ctx.dom.dropOwner(ID);
    ctx.camera.dropOwner(ID);
    ctx.post.requestBloom(ID, 0);
    if (this.worm) {
      ctx.scene.remove(this.worm.group);
      this.worm.dispose();
      this.worm = null;
    }
    if (this.sand) {
      ctx.scene.remove(this.sand.group);
      this.sand.dispose();
      this.sand = null;
    }
    this.pass?.dispose();
    this.pass = null;
  }
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
