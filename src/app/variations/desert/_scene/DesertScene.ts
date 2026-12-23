import * as THREE from "three";
import { clamp, createShared, duneHeight, lerp, smoothstep, type Shared } from "./common";
import { createTerrain, type Terrain } from "./terrain";
import { createPost, createSky } from "./sky";
import { Sand, Spice } from "./particles";
import { buildRun, Worm, type WormRun } from "./worm";
import { Curtain } from "./curtain";
import { Thumper } from "./thumper";
import { DesertAudio } from "./audio";
import { bus, type WormPhase } from "./bus";

const DEG = Math.PI / 180;
const SUN_AZ = 31 * DEG;
const THUMP_PERIOD = 0.7;

type Key = { x: number; z: number; above: number; yaw: number; pitch: number; sun: number; exposure: number };

/** Camera stops, one per section: opening, experience, work (aerial), contact (into the sun). */
const KEYS: Key[] = [
  { x: 0, z: 0, above: 15, yaw: 0, pitch: -1.2, sun: 6.5, exposure: 1.0 },
  { x: -30, z: -95, above: 42, yaw: -14, pitch: -13, sun: 8, exposure: 0.8 },
  { x: -40, z: -180, above: 180, yaw: -24, pitch: -46, sun: 6.5, exposure: 0.72 },
  { x: 70, z: 40, above: 15, yaw: 38, pitch: -0.6, sun: 1.9, exposure: 0.88 },
];

type Placed = { pos: THREE.Vector3; yaw: number; pitch: number; sun: number; exposure: number };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Particles per frame for a rate per second, with the remainder rounded at random. */
const perFrame = (rate: number, dt: number) => {
  const n = rate * dt;
  return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
};

export class DesertScene {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private shared: Shared;
  private terrain: Terrain;
  private sky: ReturnType<typeof createSky>;
  private post: ReturnType<typeof createPost>;
  private sand: Sand;
  private spice: Spice;
  private worm: Worm;
  private curtain: Curtain;
  private thumper: Thumper;
  private audio: DesertAudio;
  private ground: (x: number, z: number) => number;
  private keys: Placed[] = [];

  private reduced: boolean;
  private mobile: boolean;
  private adaptive: boolean;
  private timeScale = 1;
  private pixelRatio: number;
  private maxPixelRatio: number;
  private frameAvg = 16;
  private slowFor = 0;

  private raf = 0;
  private last = 0;
  private time = 0;
  private paused = false;
  private disposed = false;
  private firstFrame = true;
  private frame = 0;

  private stage = 0;
  private anchors: number[] = [];
  private pointer = new THREE.Vector2();
  private pointerTarget = new THREE.Vector2();
  private shake = 0;
  private shakeFloor = 0;
  private focus = 0;
  private focusTarget = new THREE.Vector3();
  private baseYaw = 0;

  private phase: WormPhase = "idle";
  private phaseTime = 0;
  private P = new THREE.Vector3();
  private Q = new THREE.Vector3();
  private right = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private signStart = new THREE.Vector3();
  private signDir = new THREE.Vector2();
  private signAmp = 0;
  private run: WormRun | null = null;
  private finale = false;
  private nextFinale = 0;
  private emerged = false;
  private dived = false;
  private moundH = 0;
  private hole1 = 0;
  private hole1Target = 0;
  private hole2 = 0;
  private hole2Target = 0;
  private nextGust = 3;
  private spiceBoost = 0;

  private ray = new THREE.Raycaster();
  private unsubs: (() => void)[] = [];
  private resizeObs: ResizeObserver | null = null;

  static create(canvas: HTMLCanvasElement): DesertScene | null {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (!gl) return null;
    try {
      return new DesertScene(canvas, gl);
    } catch {
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.mobile = matchMedia("(max-width: 760px), (pointer: coarse)").matches;
    let hq = false;
    try {
      const params = new URLSearchParams(window.location.search);
      hq = params.has("hq");
      this.timeScale = clamp(Number(params.get("ff")) || 1, 1, 12);
    } catch {
      hq = false;
    }
    this.adaptive = !hq && !this.reduced;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.pixelRatio = this.maxPixelRatio;

    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl });
    this.renderer.setPixelRatio(1);
    this.renderer.autoClear = true;
    const floatOk = this.renderer.extensions.has("EXT_color_buffer_float") || this.renderer.extensions.has("EXT_color_buffer_half_float");
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      type: floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: this.mobile ? 0 : 4,
      depthBuffer: true,
    });

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 6000);
    this.camera.rotation.order = "YXZ";

    this.shared = createShared();
    const w1 = new THREE.Vector2(0.94, 0.34).normalize();
    const w2 = w1.clone().rotateAround(new THREE.Vector2(), 30 * DEG);
    const w3 = w1.clone().rotateAround(new THREE.Vector2(), -52 * DEG);
    this.shared.uWind1.value.copy(w1);
    this.shared.uWind2.value.copy(w2);
    this.shared.uWind3.value.copy(w3);
    this.ground = (x, z) => duneHeight(x, z, w1, w2, w3);

    this.terrain = createTerrain(this.shared, this.mobile ? { n: 250, R: 2700, k: 4.4, cx: -10, cz: -150 } : { n: 420, R: 2700, k: 4.6, cx: -10, cz: -150 });
    this.sky = createSky(this.shared);
    this.post = createPost();
    this.sand = new Sand(this.shared, this.mobile ? 9000 : 22000);
    this.spice = new Spice(this.shared, this.mobile ? 900 : 2200);
    this.worm = new Worm(this.shared, this.mobile ? 110 : 150, this.mobile ? 28 : 40);
    this.curtain = new Curtain(this.shared, this.worm.NR);
    this.thumper = new Thumper(this.shared);
    this.scene.add(this.sky.mesh, this.terrain.mesh, this.worm.group, this.curtain.mesh, this.thumper.group, this.sand.points, this.spice.points);

    // Moons, high on the side away from the sun.
    const moon = (az: number, el: number) =>
      new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    (this.sky.uniforms.uMoon1.value as THREE.Vector3).copy(moon(30.5 * DEG, 9 * DEG));
    (this.sky.uniforms.uMoon2.value as THREE.Vector3).copy(moon(27.5 * DEG, 12.5 * DEG));

    const soundOn = !this.reduced;
    this.audio = new DesertAudio(soundOn);
    bus.sound.set(soundOn);
    bus.phase.set("idle");
    this.unsubs.push(
      bus.call.subscribe(() => this.callDefault()),
      bus.sound.subscribe((on) => this.audio.setEnabled(on)),
    );

    canvas.addEventListener("click", this.onClick);
    window.addEventListener("pointermove", this.onPointer, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
    this.measure();

    this.stage = 0;
    this.applyCamera(0);
    this.applyLight();
    if (this.reduced) {
      this.render();
      this.reveal("static");
    } else {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  /* ------------------------------------------------------------ setup */

  private placeKeys() {
    // The opening view turns just far enough toward the sun to keep it in frame on any screen shape.
    const halfH = Math.atan(Math.tan((this.camera.fov * DEG) / 2) * this.camera.aspect);
    const heroYaw = SUN_AZ / DEG - Math.atan(0.72 * Math.tan(halfH)) / DEG;
    // The opening camera sits on a crest, high enough that nothing ahead blocks the horizon.
    let bestX = 0;
    let best = -Infinity;
    for (let x = -90; x <= 90; x += 6) {
      const score = this.ground(x, 0) - Math.abs(x) * 0.25;
      if (score > best) {
        best = score;
        bestX = x;
      }
    }
    this.keys = KEYS.map((k, i) => {
      const x = i === 0 ? bestX : k.x + bestX * 0.5;
      const z = k.z;
      const yaw = (i === 0 ? Math.max(0, heroYaw) : k.yaw) * DEG;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      let y = this.ground(x, z) + k.above;
      if (k.above < 60) {
        for (let d = 30; d <= 700; d += 15) {
          const h = this.ground(x + fx * d, z + fz * d);
          y = Math.max(y, h + 3 - d * 0.03);
        }
      }
      return { pos: new THREE.Vector3(x, y, z), yaw, pitch: k.pitch * DEG, sun: k.sun * DEG, exposure: k.exposure };
    });
  }

  private resize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const pr = this.pixelRatio;
    this.renderer.setSize(Math.round(w * pr), Math.round(h * pr), false);
    this.rt.setSize(Math.round(w * pr), Math.round(h * pr));
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.8 ? 60 : aspect < 1.25 ? 52 : 45;
    this.camera.updateProjectionMatrix();
    this.placeKeys();
    const tanHalf = Math.tan((this.camera.fov * DEG) / 2);
    const pxScale = (h * pr) / (2 * tanHalf);
    (this.sand.uniforms.uPxScale as THREE.IUniform<number>).value = pxScale;
    (this.spice.uniforms.uPxScale as THREE.IUniform<number>).value = pxScale;
    this.thumper.glowUniforms.uPxScale.value = pxScale;
    (this.post.uniforms.uSunRadiusUV as THREE.IUniform<number>).value = 0.03 / (2 * tanHalf);
    (this.post.uniforms.uRes.value as THREE.Vector2).set(w * pr, h * pr);
    this.measure();
    if (this.reduced && !this.firstFrame) this.render();
  }

  private measure() {
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-scene-stop]"));
    this.anchors = els.map((el) => el.getBoundingClientRect().top + window.scrollY);
  }

  private stageFromScroll() {
    const a = this.anchors;
    if (a.length < 2) return 0;
    const vh = window.innerHeight;
    const maxY = Math.max(1, document.documentElement.scrollHeight - vh);
    const y = window.scrollY;
    const pts = a.map((top, i) => (i === 0 ? 0 : Math.min(Math.max(top - vh * 0.45, 1), maxY)));
    for (let i = pts.length - 1; i > 0; i--) {
      if (y >= pts[i]) return Math.min(i, KEYS.length - 1);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (y < pts[i + 1]) return i + (y - pts[i]) / Math.max(pts[i + 1] - pts[i], 1);
    }
    return 0;
  }

  /* ------------------------------------------------------------- events */

  private onPointer = (e: PointerEvent) => {
    this.pointerTarget.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  };

  private onVisibility = () => {
    this.paused = document.hidden;
    if (!this.paused) this.last = performance.now();
  };

  private onClick = (e: MouseEvent) => {
    if (this.reduced || this.phase !== "idle") return;
    const hit = this.pick(e.clientX, e.clientY);
    if (!hit) return;
    this.audio.ensure();
    this.plant(hit);
  };

  private pick(cx: number, cy: number) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    let t = 2;
    let prev = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i < 500 && t < 2600; i++) {
      p.copy(o).addScaledVector(d, t);
      if (p.y < this.ground(p.x, p.z)) {
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 18; k++) {
          const mid = (lo + hi) / 2;
          p.copy(o).addScaledVector(d, mid);
          if (p.y < this.ground(p.x, p.z)) hi = mid;
          else lo = mid;
        }
        return this.clampPlant(p);
      }
      prev = t;
      t += Math.max(1.5, t * 0.02);
    }
    return null;
  }

  /** Keep the breach inside a distance where it reads as colossal, not cropped or lost. */
  private clampPlant(p: THREE.Vector3) {
    const cam = this.camera.position;
    const dx = p.x - cam.x;
    const dz = p.z - cam.z;
    const dist = Math.hypot(dx, dz) || 1;
    const k = clamp(dist, 210, 480) / dist;
    const x = cam.x + dx * k;
    const z = cam.z + dz * k;
    return new THREE.Vector3(x, this.ground(x, z), z);
  }

  private callDefault() {
    if (this.reduced || this.phase !== "idle") return;
    this.audio.ensure();
    this.plant(this.findSpot());
  }

  /** Open sand in plain view, clear of the text, at a distance where the breach reads as colossal. */
  private findSpot() {
    const yaw = this.baseYaw;
    const cam = this.camera.position;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const rect = this.canvas.getBoundingClientRect();
    const avoid = Array.from(document.querySelectorAll<HTMLElement>("[data-scene-avoid]"))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const v = new THREE.Vector3();
    let best: THREE.Vector3 | null = null;
    let bestScore = -Infinity;
    for (let d = 240; d <= 460; d += 30) {
      for (let a = -28; a <= 28; a += 4) {
        const side = Math.tan(a * DEG) * d;
        const x = cam.x + fx * d + rx * side;
        const z = cam.z + fz * d + rz * side;
        const p = new THREE.Vector3(x, this.ground(x, z), z);
        v.set(p.x, p.y + 4, p.z).project(this.camera);
        if (v.z > 1) continue;
        const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (0.5 - v.y * 0.5) * rect.height;
        if (sx < rect.width * 0.08 || sx > rect.width * 0.92 || sy > rect.height - 80) continue;
        if (!this.inView(p)) continue;
        const hidden = avoid.some((r) => sx > r.left - 28 && sx < r.right + 28 && sy > r.top - 28 && sy < r.bottom + 28);
        // Right of centre, so the arc sweeps back across the frame toward the sun.
        const score = -Math.abs(d - 330) / 60 - Math.abs(a - 14) / 12 - (hidden ? 6 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }
    if (best) return best;
    const x = cam.x + fx * 330 - rx * 40;
    const z = cam.z + fz * 330 - rz * 40;
    return new THREE.Vector3(x, this.ground(x, z), z);
  }

  /** Whether a point `lift` units above p is visible from the camera over the dunes. */
  private inView(p: THREE.Vector3, lift = 5) {
    const cam = this.camera.position;
    for (let k = 1; k < 48; k++) {
      const t = k / 48;
      const x = cam.x + (p.x - cam.x) * t;
      const z = cam.z + (p.z - cam.z) * t;
      const y = cam.y + (p.y + lift - cam.y) * t;
      if (y < this.ground(x, z) + 0.4) return false;
    }
    return true;
  }

  private setPhase(p: WormPhase) {
    this.phase = p;
    this.phaseTime = 0;
    bus.phase.set(p);
  }

  private plant(p: THREE.Vector3) {
    this.P.copy(p);
    this.finale = false;
    const yaw = this.baseYaw;
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.thumper.place(p.x, p.y, p.z, this.time);
    this.thumper.lastThump = this.time - THUMP_PERIOD + 0.4;
    const u = this.terrain.uniforms.uThump.value as THREE.Vector4;
    u.set(p.x, p.z, -100, 1);
    this.setPhase("thumping");
  }

  private beginSign() {
    // The ridge starts just past the right edge of the frame and runs in to the thumper,
    // along whichever line keeps most of its run in sight over the dunes.
    const cam = this.camera.position;
    const halfH = Math.atan(Math.tan((this.camera.fov * DEG) / 2) * this.camera.aspect);
    const dP = Math.max(this.P.distanceTo(cam), 200);
    const cand = new THREE.Vector3();
    const probe = new THREE.Vector3();
    const ndc = new THREE.Vector3();
    let best = -1;
    for (const extra of [6, 12, 0, 18]) {
      for (const f of [1.05, 1.3, 0.85, 1.6]) {
        const ang = halfH + extra * DEG;
        cand.copy(cam).addScaledVector(this.fwd, Math.cos(ang) * dP * f).addScaledVector(this.right, Math.sin(ang) * dP * f);
        let seen = 0;
        for (let k = 1; k <= 10; k++) {
          probe.lerpVectors(cand, this.P, k / 11);
          probe.y = this.ground(probe.x, probe.z);
          if (!this.inView(probe, 3)) continue;
          ndc.copy(probe).project(this.camera);
          seen += Math.abs(ndc.x) < 0.95 ? 1 : 0.3;
        }
        if (seen > best + 0.5) {
          best = seen;
          this.signStart.copy(cand);
        }
      }
    }
    this.signDir.set(this.P.x - this.signStart.x, this.P.z - this.signStart.z).normalize();
    (this.terrain.uniforms.uSignDir.value as THREE.Vector2).copy(this.signDir);
    (this.terrain.uniforms.uSignFrom.value as THREE.Vector2).set(this.signStart.x, this.signStart.z);
    this.signAmp = 0;
    this.setPhase("sign");
  }

  private beginEruption(finale: boolean) {
    this.finale = finale;
    const R = finale ? 30 : 18;
    const H = R * 5.4;
    const D = R * 9.5;
    const up = new THREE.Vector3(0, 1, 0);
    const P = this.P;
    const appr = this.right.clone();
    const arch = this.right.clone().multiplyScalar(-0.82).addScaledVector(this.fwd, finale ? 0 : -0.57).normalize();
    const at = (base: THREE.Vector3, a: number, h: number, f: number) =>
      base.clone().addScaledVector(appr, a).addScaledVector(up, h).addScaledVector(arch, f);
    const Q = P.clone().addScaledVector(arch, D);
    Q.y = this.ground(Q.x, Q.z) - R * 0.1;
    this.Q.copy(Q);
    const pts = [
      at(P, R * 24, -R * 5.5, 0),
      at(P, R * 9, -R * 3.6, 0),
      at(P, R * 2.2, -R * 1.6, 0),
      at(P, 0, -R * 0.15, 0),
      at(P, 0, H * 0.42, D * 0.04),
      at(P, 0, H, D * 0.38),
      at(P, 0, H * 0.6, D * 0.78),
      Q.clone(),
      Q.clone().addScaledVector(arch, R * 2.4).addScaledVector(up, -R * 2.8),
      Q.clone().addScaledVector(arch, R * 6.5).addScaledVector(up, -R * 9),
      Q.clone().addScaledVector(arch, R * 16).addScaledVector(up, -R * 16),
    ];
    this.run = buildRun(pts, R, R * 19, finale ? 105 : 72, this.ground);
    this.worm.setFogScale(finale ? 0.32 : 0.55);
    this.curtain.setFogScale(finale ? 0.45 : 0.7);
    this.worm.start(this.run, this.run.uEmerge - R * 3.6);
    this.emerged = false;
    this.dived = false;
    this.moundH = 0;
    this.focusTarget.copy(P).addScaledVector(up, H * 0.55).addScaledVector(arch, D * 0.28);
    this.setPhase("erupting");
  }

  /* -------------------------------------------------------------- loop */

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = Math.min(Math.max((now - this.last) / 1000, 0), 0.05);
    const dt = raw * this.timeScale;
    this.last = now;
    if (this.paused) return;
    this.update(dt);
    this.render();
    this.adapt(now, raw);
    if (this.firstFrame) {
      this.firstFrame = false;
      this.reveal("webgl");
    }
  };

  private reveal(mode: "webgl" | "static") {
    this.firstFrame = false;
    this.canvas.dataset.ready = "true";
    bus.mode.set(mode);
  }

  private adapt(now: number, dt: number) {
    if (!this.adaptive || dt <= 0) return;
    this.frameAvg = this.frameAvg * 0.95 + dt * 1000 * 0.05;
    if (this.frameAvg > 30) this.slowFor += dt;
    else this.slowFor = Math.max(0, this.slowFor - dt);
    if (this.slowFor > 1.5 && this.pixelRatio > this.maxPixelRatio * 0.55) {
      this.pixelRatio = Math.max(this.maxPixelRatio * 0.55, this.pixelRatio * 0.85);
      this.slowFor = 0;
      this.resize();
    }
  }

  private update(dt: number) {
    this.time += dt;
    this.frame++;
    this.shared.uTime.value = this.time;
    (this.post.uniforms.uTime as THREE.IUniform<number>).value = this.time;
    if (this.frame % 45 === 0) this.measure();

    const target = this.stageFromScroll();
    this.stage += (target - this.stage) * (1 - Math.exp(-dt * 3.2));
    this.pointer.lerp(this.pointerTarget, 1 - Math.exp(-dt * 2.5));

    this.updateEvent(dt);
    this.applyCamera(dt);
    this.applyLight();

    // Finale: a far worm breaches across the sun once you reach the contact section.
    if (this.stage > 2.55 && this.phase === "idle" && this.time > this.nextFinale) {
      this.startFinale();
    }

    this.spiceBoost *= Math.exp(-dt / 2.6);
    this.shared.uSpiceBoost.value = this.spiceBoost;

    this.nextGust -= dt;
    if (this.nextGust <= 0) {
      this.gust();
      this.nextGust = rand(4.5, 8.5);
    }
    this.sand.flush();
  }

  private applyCamera(dt: number) {
    const s = clamp(this.stage, 0, this.keys.length - 1);
    const i = Math.min(Math.floor(s), this.keys.length - 2);
    const f = s - i;
    const t = f * f * f * (f * (f * 6 - 15) + 10);
    const a = this.keys[i];
    const b = this.keys[i + 1];
    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, t);
    let yaw = lerp(a.yaw, b.yaw, t);
    let pitch = lerp(a.pitch, b.pitch, t);
    this.baseYaw = yaw;
    if (!this.reduced) {
      pos.x += Math.sin(this.time * 0.05) * 4;
      pos.z += Math.sin(this.time * 0.037 + 1.3) * 3;
      yaw += Math.sin(this.time * 0.03) * 0.5 * DEG - this.pointer.x * 1.6 * DEG;
      pitch += -this.pointer.y * 0.9 * DEG;
    }
    pos.y = Math.max(pos.y, this.ground(pos.x, pos.z) + 5);

    // During a nearby breach the camera leans toward it.
    const want = this.phase === "erupting" && !this.finale && this.stage < 0.6 ? 1 : 0;
    this.focus += (want - this.focus) * (1 - Math.exp(-dt * (want ? 1.6 : 0.8)));
    if (this.focus > 0.001) {
      const d = this.focusTarget.clone().sub(pos);
      const fYaw = Math.atan2(-d.x, -d.z);
      const fPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      let dy = fYaw - yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      yaw += dy * this.focus * 0.45;
      pitch += (fPitch - pitch) * this.focus * 0.55;
    }

    this.shake = Math.max(this.shake * Math.exp(-dt * 1.7), this.shakeFloor);
    const sh = this.shake;
    let roll = 0;
    if (sh > 0.001) {
      const tt = this.time;
      pos.x += (Math.sin(tt * 31) + Math.sin(tt * 17.3)) * 0.45 * sh;
      pos.y += (Math.sin(tt * 27.1) + Math.sin(tt * 13.7)) * 0.35 * sh;
      pitch += Math.sin(tt * 23.3) * 0.004 * sh;
      roll = Math.sin(tt * 19.7) * 0.006 * sh;
    }
    this.camera.position.copy(pos);
    this.camera.rotation.set(pitch, yaw, roll);
    this.camera.updateMatrixWorld();
    this.sky.mesh.position.copy(pos);

    this.updateSunScreen(pos);
    const exp = lerp(a.exposure, b.exposure, t);
    (this.post.uniforms.uExposure as THREE.IUniform<number>).value = exp;
    // Screen height of the horizon, for the heat shimmer band.
    const hp = new THREE.Vector3(pos.x - Math.sin(yaw) * 3000, pos.y, pos.z - Math.cos(yaw) * 3000).project(this.camera);
    (this.post.uniforms.uHorizonY as THREE.IUniform<number>).value = clamp(hp.y * 0.5 + 0.5, -1, 2);
    (this.post.uniforms.uShimmer as THREE.IUniform<number>).value = this.reduced ? 0 : 1 + s * 0.15;
  }

  private sunVis = 0;

  /** Where the sun sits on screen and whether a dune hides it, for the bloom in the grade. */
  private updateSunScreen(cam: THREE.Vector3) {
    const S = this.shared.uSunDir.value;
    const p = cam.clone().addScaledVector(S, 1000).project(this.camera);
    let vis = p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6 ? 1 : 0;
    if (vis) {
      for (let t = 20; t < 2600; t *= 1.18) {
        const y = cam.y + S.y * t;
        if (y < this.ground(cam.x + S.x * t, cam.z + S.z * t) + 1) {
          vis = 0;
          break;
        }
      }
    }
    this.sunVis += (vis - this.sunVis) * 0.2;
    (this.post.uniforms.uSunScreen.value as THREE.Vector3).set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, this.sunVis);
  }

  private applyLight() {
    const s = clamp(this.stage, 0, this.keys.length - 1);
    const i = Math.min(Math.floor(s), this.keys.length - 2);
    const f = s - i;
    const t = f * f * (3 - 2 * f);
    const e = lerp(this.keys[i].sun, this.keys[i + 1].sun, t);
    const S = this.shared.uSunDir.value.set(-Math.sin(SUN_AZ) * Math.cos(e), Math.sin(e), -Math.cos(SUN_AZ) * Math.cos(e));
    this.shared.uSunH.value.set(S.x, S.z).normalize();
    this.shared.uSunTan.value = Math.tan(e);
    const warm = smoothstep(10 * DEG, 0.5 * DEG, e);
    const I = lerp(6.2, 5.2, warm);
    this.shared.uSunCol.value.setRGB(I * 1.0, I * lerp(0.76, 0.5, warm), I * lerp(0.52, 0.24, warm));
    this.shared.uZenith.value.set("#5f6f7d").lerp(new THREE.Color("#4a5568"), warm);
    this.shared.uHorizon.value.set("#e8c595").lerp(new THREE.Color("#f2ad72"), warm);
    this.shared.uGlow.value.set("#f6c286").lerp(new THREE.Color("#ff9248"), warm);
    this.shared.uSkyAmb.value.setRGB(lerp(0.14, 0.11, warm), lerp(0.155, 0.11, warm), lerp(0.2, 0.16, warm));
    this.shared.uBounce.value.setRGB(lerp(0.32, 0.3, warm), lerp(0.19, 0.14, warm), lerp(0.1, 0.06, warm));
  }

  /* ------------------------------------------------------------ worm */

  private updateEvent(dt: number) {
    this.phaseTime += dt;
    const tu = this.terrain.uniforms;
    const time = this.time;

    if (this.phase === "thumping" || this.phase === "sign") {
      this.thumper.animate(time, THUMP_PERIOD);
      if (time - this.thumper.lastThump >= THUMP_PERIOD) {
        this.thumper.lastThump = time;
        (tu.uThump.value as THREE.Vector4).z = time;
        this.audio.thump(1);
        this.puff(this.P, 26, 2);
      }
    }

    if (this.phase === "thumping" && this.phaseTime > 2.3) this.beginSign();

    if (this.phase === "sign") {
      const dur = 3.9;
      const p = Math.min(this.phaseTime / dur, 1);
      const e = Math.pow(p, 1.35);
      const x = lerp(this.signStart.x, this.P.x, e);
      const z = lerp(this.signStart.z, this.P.z, e);
      this.signAmp = lerp(this.signAmp, 4.5 + 3.5 * p, 1 - Math.exp(-dt * 3));
      (tu.uSign.value as THREE.Vector4).set(x, z, this.signAmp * smoothstep(0, 0.12, p), 0);
      this.audio.rumble(0.12 + 0.55 * p, 80 + 140 * p);
      this.shakeFloor = 0.05 + 0.12 * p;
      const n = perFrame(this.mobile ? 900 : 2400, dt);
      const perp = new THREE.Vector2(-this.signDir.y, this.signDir.x);
      const lift = this.signAmp;
      for (let k = 0; k < n; k++) {
        const lat = rand(-16, 16);
        const back = rand(-6, 30);
        const px = x + perp.x * lat - this.signDir.x * back;
        const pz = z + perp.y * lat - this.signDir.y * back;
        const py = this.ground(px, pz) + lift * 0.8;
        const out = lat * 0.25;
        this.sand.emit(time - rand(0, dt), px, py, pz, this.signDir.x * 9 + perp.x * out + rand(-2, 2), rand(5, 13), this.signDir.y * 9 + perp.y * out + rand(-2, 2), rand(1.2, 2.4), rand(0.35, 0.8), 0, 0.6);
      }
      // A line of dust that hangs in the air behind the ridge.
      for (let k = perFrame(this.mobile ? 60 : 110, dt); k > 0; k--) {
        const back = rand(0, 30);
        const px = x - this.signDir.x * back + rand(-8, 8);
        const pz = z - this.signDir.y * back + rand(-8, 8);
        const py = this.ground(px, pz) + lift * 0.6;
        const tall = Math.random() < 0.25;
        this.sand.emit(time - rand(0, dt), px, py, pz, this.signDir.x * 2 + rand(-1, 1), tall ? rand(9, 16) : rand(3, 8), this.signDir.y * 2 + rand(-1, 1), rand(5, 7.5), rand(8, 15), 1, 0.6, 0.9);
      }
      if (p >= 1) this.beginEruption(false);
    }

    if (this.phase === "erupting" && this.run) this.updateWorm(dt);

    if (this.phase === "settling") {
      this.shakeFloor = 0;
      this.audio.rumble(0, 60);
      this.audio.hiss(0);
      if (this.phaseTime > 2.6) {
        this.setPhase("idle");
        if (this.finale) this.nextFinale = this.time + 13;
      }
    }

    // Ease the disturbed sand back to rest.
    this.hole1 += (this.hole1Target - this.hole1) * (1 - Math.exp(-dt * (this.hole1Target > this.hole1 ? 6 : 0.7)));
    this.hole2 += (this.hole2Target - this.hole2) * (1 - Math.exp(-dt * (this.hole2Target > this.hole2 ? 6 : 0.7)));
    (tu.uHole.value as THREE.Vector4).w = this.hole1;
    (tu.uHole2.value as THREE.Vector4).w = this.hole2;
    const sign = tu.uSign.value as THREE.Vector4;
    if (this.phase !== "sign" && sign.z > 0) sign.z = Math.max(0, sign.z - dt * 3);
  }

  private updateWorm(dt: number) {
    const run = this.run!;
    const worm = this.worm;
    const tu = this.terrain.uniforms;
    const R = run.radius;
    const far = this.finale;
    worm.advance(dt);
    worm.update();
    this.curtain.update(worm, this.ground, this.right.clone().set(this.camera.matrixWorld.elements[0], 0, this.camera.matrixWorld.elements[2]).normalize());
    const u = worm.headU;
    const L = run.bodyLength;
    const prox = far ? 0 : clamp(1.35 - this.P.distanceTo(this.camera.position) / 420, 0.2, 1);

    // The sand heaves before it breaks.
    if (!this.emerged) {
      const k = smoothstep(run.uEmerge - R * 3.6, run.uEmerge, u);
      this.moundH = R * 0.5 * k;
      (tu.uMound.value as THREE.Vector4).set(this.P.x, this.P.z, R * 1.7, this.moundH);
      this.shakeFloor = far ? 0 : 0.15 + 0.35 * k * prox;
      this.audio.rumble(far ? 0.25 : 0.7 + 0.3 * k, 140 + 60 * k);
    } else if (this.moundH > 0) {
      this.moundH = Math.max(0, this.moundH - dt * R * 0.8);
      (tu.uMound.value as THREE.Vector4).w = this.moundH;
    }

    if (!this.emerged && u >= run.uEmerge - R * 0.4) {
      this.emerged = true;
      this.thumper.group.visible = false;
      (tu.uThump.value as THREE.Vector4).w = 0;
      (tu.uHole.value as THREE.Vector4).set(this.P.x, this.P.z, R * 1.15, this.hole1);
      this.hole1Target = 1;
      this.shake = Math.max(this.shake, far ? 0 : 1.1 * prox);
      this.audio.roar(far ? 0.35 : 1);
      this.burst(this.P, R, far ? 0.55 : 1, far ? 2.2 : 1);
    }

    if (this.emerged) {
      this.shakeFloor = far ? 0 : 0.14 * prox;
      this.cascade(R, far, dt);
      this.audio.hiss(far ? 0.15 : 0.6);
    }

    if (!this.dived && u >= run.uDive) {
      this.dived = true;
      (tu.uHole2.value as THREE.Vector4).set(this.Q.x, this.Q.z, R * 1.15, this.hole2);
      this.hole2Target = 1;
      this.shake = Math.max(this.shake, far ? 0 : 0.55 * prox);
      this.audio.roar(far ? 0.2 : 0.55);
      this.burst(this.Q, R, far ? 0.35 : 0.6, far ? 2.2 : 1);
    }

    if (u - L >= run.uEmerge && this.hole1Target > 0) this.hole1Target = 0;
    if (u - L >= run.uDive + R * 0.6) {
      this.hole2Target = 0;
      worm.stop();
      this.curtain.hide();
      this.run = null;
      this.spiceBoost = 1;
      this.audio.rumble(0, 60);
      this.setPhase("settling");
    }
  }

  private startFinale() {
    const k = this.keys[3];
    const yaw = k.yaw;
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const sun = new THREE.Vector3(this.shared.uSunH.value.x, 0, this.shared.uSunH.value.y);
    const x = k.pos.x + sun.x * 1250 - this.right.x * 120;
    const z = k.pos.z + sun.z * 1250 - this.right.z * 120;
    this.P.set(x, this.ground(x, z), z);
    this.right.multiplyScalar(-1);
    this.beginEruption(true);
  }

  /* ------------------------------------------------------- particles */

  private puff(at: THREE.Vector3, n: number, dust: number) {
    const t = this.time;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(2, 7);
      this.sand.emit(t, at.x + Math.cos(a), at.y + 0.3, at.z + Math.sin(a), Math.cos(a) * sp, rand(1.5, 4), Math.sin(a) * sp, rand(0.6, 1.3), rand(0.12, 0.3), 0, 1.2);
    }
    for (let i = 0; i < dust; i++) {
      this.sand.emit(t, at.x + rand(-1, 1), at.y + 0.6, at.z + rand(-1, 1), rand(-1.5, 1.5), rand(0.5, 1.5), rand(-1.5, 1.5), rand(1.6, 2.6), rand(1.4, 2.6), 1, 1.2);
    }
  }

  private burst(at: THREE.Vector3, R: number, amount: number, scale: number) {
    const t = this.time;
    const n = Math.round((this.mobile ? 1100 : 2600) * amount);
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * R * 1.3;
      const out = rand(3, 16) * (scale > 1 ? 1.6 : 1);
      this.sand.emit(
        t,
        at.x + Math.cos(a) * r,
        at.y + rand(0, 3),
        at.z + Math.sin(a) * r,
        Math.cos(a) * out,
        rand(18, 48) * (scale > 1 ? 1.7 : 1),
        Math.sin(a) * out,
        rand(3, 5.5),
        rand(0.3, 0.85) * scale,
        0,
        0.2,
      );
    }
    const d = Math.round((this.mobile ? 90 : 220) * amount);
    for (let i = 0; i < d; i++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * R * 1.7;
      this.sand.emit(t + rand(0, 0.5), at.x + Math.cos(a) * r, at.y + rand(0, 8), at.z + Math.sin(a) * r, Math.cos(a) * rand(2, 10), rand(3, 14), Math.sin(a) * rand(2, 10), rand(5, 9), rand(9, 20) * scale, 1, 0.55, 0.85);
    }
  }

  private cascade(R: number, far: boolean, dt: number) {
    const worm = this.worm;
    const { NR, NA } = worm;
    const n = perFrame(far ? (this.mobile ? 220 : 480) : this.mobile ? 600 : 1500, dt);
    const scale = far ? 1.6 : 1;
    for (let k = 0; k < n; k++) {
      // Bias toward the front of the body, where sand pours off as it rises.
      const s = 1 - Math.pow(Math.random(), 1.8) * 0.85;
      const i = Math.min(NR - 1, Math.floor(s * (NR - 1)));
      const cx = worm.spine[i * 3];
      const cy = worm.spine[i * 3 + 1];
      const cz = worm.spine[i * 3 + 2];
      if (cy < this.ground(cx, cz) + worm.ringRadius[i] * 0.2) continue;
      const j = Math.floor(Math.random() * NA);
      const o = (i * (NA + 1) + j) * 3;
      const ny = worm.nrm[o + 1];
      if (ny < -0.25) continue;
      const px = worm.pos[o] + worm.nrm[o] * 0.4;
      const py = worm.pos[o + 1] + ny * 0.4;
      const pz = worm.pos[o + 2] + worm.nrm[o + 2] * 0.4;
      const sp = rand(1.5, 5);
      const veil = Math.random() < 0.25;
      this.sand.emit(
        this.time - rand(0, dt),
        px,
        py,
        pz,
        worm.nrm[o] * sp * (veil ? 0.3 : 1) + rand(-1.5, 1.5),
        ny * sp * (veil ? 0.2 : 1) + rand(-1, 1.5),
        worm.nrm[o + 2] * sp * (veil ? 0.3 : 1) + rand(-1.5, 1.5),
        rand(2.6, 4.8),
        (veil ? rand(2.4, 4.5) : rand(0.3, 0.75)) * scale,
        veil ? 2 : 0,
        veil ? 0.5 : 0.22,
        veil ? 0.7 : 0.9,
      );
    }
    // Dust billows up where the sheets of sand land.
    const pour = this.curtain.pour;
    const base = this.curtain.base;
    for (let k = perFrame(far ? (this.mobile ? 18 : 40) : this.mobile ? 30 : 70, dt); k > 0; k--) {
      const i = Math.floor(Math.random() * NR);
      if (pour[i] < 0.12 || Math.random() > pour[i]) continue;
      this.sand.emit(
        this.time - rand(0, dt),
        base[i * 3] + rand(-R, R) * 0.6,
        base[i * 3 + 1] + rand(0, 2),
        base[i * 3 + 2] + rand(-R, R) * 0.6,
        rand(-3, 3),
        rand(2, 7),
        rand(-3, 3),
        rand(4, 7),
        rand(8, 16) * scale,
        1,
        0.5,
        0.8,
      );
    }
  }

  private gust() {
    if (this.reduced) return;
    const t = this.time;
    const cam = this.camera.position;
    const yaw = this.baseYaw + rand(-0.4, 0.4);
    const d = rand(70, 260);
    const cx = cam.x - Math.sin(yaw) * d;
    const cz = cam.z - Math.cos(yaw) * d;
    const w = this.shared.uWind1.value;
    // A thin veil of sand skating off the surface: many fine motes, not a few big puffs.
    const n = this.mobile ? 140 : 320;
    for (let i = 0; i < n; i++) {
      const along = rand(-40, 40);
      const x = cx - w.y * along + rand(-5, 5);
      const z = cz + w.x * along + rand(-5, 5);
      const y = this.ground(x, z) + rand(0.1, 1.5);
      const sp = rand(9, 18);
      this.sand.emit(t + rand(0, 0.9), x, y, z, w.x * sp, rand(0.4, 2), w.y * sp, rand(2.5, 4.5), rand(0.4, 1.1), 1, 0.12, 0.55);
    }
  }

  /* ----------------------------------------------------------- render */

  private render() {
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, this.camera);
    (this.post.uniforms.tScene as THREE.IUniform<THREE.Texture>).value = this.rt.texture;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.post.scene, this.post.camera);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("click", this.onClick);
    window.removeEventListener("pointermove", this.onPointer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.resizeObs?.disconnect();
    this.unsubs.forEach((u) => u());
    this.audio.dispose();
    this.terrain.dispose();
    this.sky.dispose();
    this.post.dispose();
    this.sand.dispose();
    this.spice.dispose();
    this.worm.dispose();
    this.curtain.dispose();
    this.thumper.dispose();
    this.rt.dispose();
    this.renderer.dispose();
    bus.phase.set("idle");
    bus.mode.set("loading");
  }
}
