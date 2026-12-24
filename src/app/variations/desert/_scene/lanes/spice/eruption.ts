import * as THREE from "three";
import { clamp, rand, SKY_GLSL } from "../../common";
import { byTier } from "../../core/quality";
import { FULLSCREEN_VERT } from "../../core/fullscreen";
import type { GlowDecal } from "../../core/ground";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { floatTargetType, PingPong, sideFor } from "./gpgpu";
import { claimGlow } from "./glow";
import { SP_CURL_GLSL, SP_HASH_GLSL, SP_SIMPLEX_GLSL } from "./glsl";

/*
 * #7 The spice eruption: a towering geyser of glittering spice, simulated on the GPU (ping-pong float textures, one
 * MRT pass per frame; counts from quality.gpuParticles, 16k on low to 262k on ultra). Curl-noise turbulence, a crown
 * that opens into an umbrella, a slow glittering fall that drifts downwind, and a vortex the cursor stirs.
 *
 * Triggers:
 * - the end of the work zone (work.pinned > 0.9): the big geyser, ahead of the camera, for as long as you stay;
 * - huntCaught {x, z}: a burst that fires when the hunting worm breaks the surface there (synced to its 'erupt').
 * Emits eruptionStart. Exposes `eruption` (eruptAt / stop) for other lanes and the lab.
 */

export interface EruptOpts {
  /** Geyser height in world units (default 230). */
  height?: number;
  /** Seconds of emission; Infinity keeps going until stop() (default). */
  duration?: number;
  /** Launch power multiplier (default 1). */
  power?: number;
  source?: "work" | "hunt" | "lab" | "other";
}

export interface EruptionApi {
  /** Erupt at a ground point now. Returns false under reduced motion with no float targets. */
  eruptAt(x: number, z: number, opts?: EruptOpts): boolean;
  /** Stop emitting: the spice already in the air falls and fades. */
  stop(): void;
  /** Emitting or still falling. */
  readonly active: boolean;
  readonly origin: THREE.Vector3;
}

declare module "../../core/types" {
  interface SystemApis {
    eruption: EruptionApi;
  }
}

const MAX_LIFE = 12.5;

const SIM = /* glsl */ `
precision highp float;
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform float uDt;
uniform float uTime;
uniform float uEmit;
uniform float uPower;
uniform float uHeight;
uniform float uVent;
uniform float uGravity;
uniform float uFloor;
uniform vec3 uWind;
uniform vec4 uVortex;
uniform vec3 uVortexAxis;
uniform vec3 uStir;
uniform float uVortexR;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
${SP_HASH_GLSL}
${SP_SIMPLEX_GLSL}
${SP_CURL_GLSL}

float lifeOf(float seed) { return mix(5.5, ${MAX_LIFE.toFixed(1)}, fract(seed * 7.13)); }

void launch(float seed, inout vec3 p, inout vec3 v) {
  vec3 r = spHash31(seed * 1931.7 + uTime * 17.13);
  vec3 r2 = spHash31(seed * 577.3 + uTime * 3.71 + 11.0);
  float cls = fract(seed * 13.37);
  float ang = r.x * 6.2831853;
  float rad = sqrt(r.y);
  vec2 dir = vec2(cos(ang), sin(ang));
  // The column pulses, so it climbs in surges.
  float pulse = 0.84 + 0.16 * sin(uTime * 2.3 + r2.x * 0.8) * sin(uTime * 0.71 + 1.3);
  // Classes: the core jet, a lower veil that skirts the base, and fast sparks that arc out high.
  float hFrac = cls < 0.62 ? mix(0.55, 1.08, r.z) : (cls < 0.9 ? mix(0.16, 0.5, r.z) : mix(0.85, 1.35, r.z));
  float spread = cls < 0.62 ? 0.07 : (cls < 0.9 ? 0.4 : 0.26);
  float v0 = sqrt(2.0 * uGravity * uHeight * hFrac) * uPower * pulse;
  p = vec3(dir.x * rad * uVent, 0.3 + r2.y * 2.5, dir.y * rad * uVent);
  float o = spread * v0 * (0.35 + 0.65 * rad);
  v = vec3(dir.x * o + (r2.z - 0.5) * 4.0, v0, dir.y * o + (r2.x - 0.5) * 4.0);
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(tPos, c, 0);
  vec4 V = texelFetch(tVel, c, 0);
  float seed = V.w;
  float life = lifeOf(seed);
  float age0 = P.w;
  float age = age0 + uDt;
  vec3 p = P.xyz;
  vec3 v = V.xyz;
  if (age0 < 0.0) {
    // Waiting to be born.
    if (age < 0.0) { oPos = vec4(p, age); oVel = V; return; }
    launch(seed, p, v);
  } else if (age0 >= life) {
    // Parked (dead).
    if (uEmit < 0.5) { oPos = P; oVel = V; return; }
    launch(seed, p, v);
    age = fract(seed * 91.7 + uTime) * uDt;
  } else if (age >= life || p.y < uFloor) {
    if (uEmit < 0.5) { oPos = vec4(p, life + 1.0); oVel = vec4(0.0, 0.0, 0.0, seed); return; }
    launch(seed, p, v);
    age = fract(seed * 91.7 + uTime) * uDt;
  }

  float hn = clamp(p.y / uHeight, 0.0, 1.6);
  v.y -= uGravity * uDt;
  // Fine spice floats once it starts to fall.
  float fallK = v.y < 0.0 ? 2.1 : 0.1;
  v *= exp(-uDt * fallK * vec3(0.55, 1.0, 0.55));
  vec3 curl = spCurl(p * 0.0125 + vec3(0.0, -uTime * 0.18, 0.0));
  float turb = mix(3.0, 30.0, smoothstep(0.12, 0.85, hn)) * (v.y < 0.0 ? 1.25 : 0.55);
  v += curl * turb * uDt;
  // The crown opens into an umbrella, and the veil drifts downwind.
  float rr = length(p.xz) + 1e-3;
  float crown = smoothstep(0.55, 1.0, hn) * (v.y < 8.0 ? 1.0 : 0.25);
  v.xz += p.xz / rr * crown * 11.0 * uDt;
  float drift = smoothstep(0.15, 0.9, hn) * (v.y < 0.0 ? 1.0 : 0.3);
  v.xz += (uWind.xz - v.xz) * drift * 0.3 * uDt;
  // The cursor's vortex: a swirl around the view ray through the pointer, plus a push along its motion.
  vec3 q = p - uVortex.xyz;
  vec3 along = uVortexAxis * dot(q, uVortexAxis);
  vec3 perp = q - along;
  float d = length(perp) + 1e-3;
  float R = uVortexR;
  float fall = exp(-d * d / (R * R)) * exp(-dot(along, along) / (R * R * 16.0));
  vec3 swirl = cross(uVortexAxis, perp) / d;
  v += ((swirl * 70.0 - perp / d * 16.0) * uVortex.w + uStir * 2.5) * fall * uDt;
  p += v * uDt;
  oPos = vec4(p, age);
  oVel = vec4(v, seed);
}
`;

const VERT = /* glsl */ `
precision highp float;
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform float uSide;
uniform vec3 uOrigin;
uniform float uPxScale;
uniform float uLevel;
uniform float uTwinkle;
uniform float uGain;
varying vec3 vCol;
${SKY_GLSL}
void main() {
  int side = int(uSide);
  ivec2 c = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 P = texelFetch(tPos, c, 0);
  vec4 V = texelFetch(tVel, c, 0);
  float seed = V.w;
  float life = mix(5.5, ${MAX_LIFE.toFixed(1)}, fract(seed * 7.13));
  float age = P.w;
  if (age < 0.0 || age >= life || uLevel <= 0.0) {
    vCol = vec3(0.0);
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 wp = P.xyz + uOrigin;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float depth = max(-mv.z, 0.5);
  float t = age / life;
  float speed = length(V.xyz);
  float cls = fract(seed * 13.37);
  float sz = mix(0.3, 0.85, fract(seed * 31.7)) * (cls > 0.9 ? 0.6 : 1.0) * (1.0 + 0.5 * smoothstep(0.3, 1.0, t));
  float px = sz * uPxScale / depth;
  gl_PointSize = clamp(px, 1.0, 6.5);
  vec3 hot = vec3(1.0, 0.62, 0.26) * 2.6;
  vec3 warm = vec3(1.0, 0.38, 0.07) * 1.5;
  vec3 deep = vec3(0.62, 0.15, 0.025) * 0.8;
  vec3 col = mix(warm, hot, smoothstep(25.0, 90.0, speed));
  col = mix(col, deep, smoothstep(0.45, 1.0, t));
  // Thousands overlap in the jet: scale the body by the count so it stays orange instead of summing to white.
  col *= uGain;
  // Glitter: a share of grains flash as they tumble.
  float tw = sin(uTwinkle * (5.0 + 22.0 * fract(seed * 91.3)) + seed * 400.0);
  tw = pow(max(tw, 0.0), 30.0) * step(0.45, fract(seed * 5.3));
  col += vec3(1.0, 0.66, 0.3) * tw * 4.5 * sqrt(uGain);
  vec3 toP = normalize(wp - cameraPosition);
  col *= 1.0 + 2.5 * pow(max(dot(toP, uSunDir), 0.0), 8.0);
  col *= 1.0 + uTrance * 0.8;
  float a = smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.7, 1.0, t)) * clamp(px, 0.0, 1.0);
  float fog = fogFactor(length(wp - cameraPosition));
  vCol = col * a * (1.0 - fog * 0.85) * uLevel;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
layout(location = 0) out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q) * 4.0;
  float a = exp(-r2 * 3.0) * (1.0 - r2);
  if (a <= 0.004) discard;
  outColor = vec4(vCol * a, 0.0);
}
`;

type State = "idle" | "running" | "draining";

export class EruptionSystem implements System, EruptionApi {
  readonly name = "eruption";
  readonly origin = new THREE.Vector3();
  private ctx!: Ctx;
  private q!: QualityBudget;
  private type: THREE.TextureDataType | null = null;
  private sim: PingPong | null = null;
  private simMat: THREE.ShaderMaterial | null = null;
  private points: THREE.Points | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private mat: THREE.ShaderMaterial | null = null;
  private glowTex: THREE.CanvasTexture | null = null;
  private glow: GlowDecal | null = null;
  private state: State = "idle";
  private source: EruptOpts["source"] = "other";
  private emitLeft = Infinity;
  private drainLeft = 0;
  private level = 0;
  private height = 230;
  private power = 1;
  private simTime = 0;
  private twinkle = 0;
  private workOn = false;
  private pendingHunt: { x: number; z: number; t: number } | null = null;
  private ray = new THREE.Raycaster();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private vortex = new THREE.Vector3();
  private vortexPrev = new THREE.Vector3();
  private stir = new THREE.Vector3();
  private vortexOn = 0;
  private unsubs: (() => void)[] = [];

  get active() {
    return this.state !== "idle";
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.type = floatTargetType(ctx.renderer);
    ctx.api.provide("eruption", this);
    this.unsubs.push(
      ctx.events.on("huntCaught", ({ x, z }) => {
        this.pendingHunt = { x, z, t: 0 };
      }),
      ctx.events.on("erupt", (e) => {
        const p = this.pendingHunt;
        if (!p || e.source !== "hunt") return;
        this.pendingHunt = null;
        this.eruptAt(e.x, e.z, { height: 150, duration: 4.5, power: 1, source: "hunt" });
      }),
    );
  }

  /* ------------------------------------------------------------------ build */

  private build() {
    if (this.sim || !this.type) return !!this.sim;
    const side = sideFor(this.q.gpuParticles);
    this.simMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tPos: { value: null },
        tVel: { value: null },
        uDt: { value: 0 },
        uTime: { value: 0 },
        uEmit: { value: 1 },
        uPower: { value: 1 },
        uHeight: { value: 230 },
        uVent: { value: 7 },
        uGravity: { value: 24 },
        uFloor: { value: -8 },
        uWind: { value: new THREE.Vector3(6, 0, 2) },
        uVortex: { value: new THREE.Vector4(0, -1e4, 0, 0) },
        uVortexAxis: { value: new THREE.Vector3(0, 0, -1) },
        uStir: { value: new THREE.Vector3() },
        uVortexR: { value: 40 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SIM,
      depthTest: false,
      depthWrite: false,
    });
    this.sim = new PingPong(side, ["tPos", "tVel"], this.type, this.simMat);
    const n = side * side;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n), 1));
    // Vertices are placed from gl_VertexID: give three a bounding sphere so it never computes one from this stub.
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geo.setDrawRange(0, n);
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...this.ctx.atmosphere.uniforms,
        tPos: { value: null },
        tVel: { value: null },
        uSide: { value: side },
        uOrigin: { value: this.origin },
        uPxScale: this.ctx.view.uPxScale,
        uLevel: { value: 0 },
        uTwinkle: { value: 0 },
        uGain: { value: Math.min(1, Math.max(0.14, 36000 / n)) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.points.visible = false;
    this.ctx.scene.add(this.points);
    return true;
  }

  private teardown() {
    if (this.points) this.ctx.scene.remove(this.points);
    this.sim?.dispose();
    this.simMat?.dispose();
    this.geo?.dispose();
    this.mat?.dispose();
    this.sim = null;
    this.simMat = null;
    this.geo = null;
    this.mat = null;
    this.points = null;
  }

  private glowDecal() {
    if (this.glow) return this.glow;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, "rgba(255,170,70,1)");
      grad.addColorStop(0.25, "rgba(255,110,25,0.65)");
      grad.addColorStop(0.6, "rgba(255,70,10,0.18)");
      grad.addColorStop(1, "rgba(255,60,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    this.glowTex = new THREE.CanvasTexture(c);
    this.glowTex.colorSpace = THREE.NoColorSpace;
    this.glow = this.ctx.ground.addGlowDecal({ texture: this.glowTex, x: 0, z: 0, width: 10, depth: 10, intensity: 0 });
    return this.glow;
  }

  /* -------------------------------------------------------------------- api */

  eruptAt(x: number, z: number, opts: EruptOpts = {}) {
    if (!this.build() || !this.sim) return false;
    const ctx = this.ctx;
    this.height = opts.height ?? 230;
    this.power = opts.power ?? 1;
    this.emitLeft = opts.duration ?? Infinity;
    this.source = opts.source ?? "other";
    this.origin.set(x, ctx.ground.height(x, z), z);
    // Seed: everyone waits underground, births front-loaded so the eruption opens with a surge.
    const side = this.sim.size;
    const n = side * side;
    const pos = new Float32Array(n * 4);
    const vel = new Float32Array(n * 4);
    const spawn = Math.min(MAX_LIFE, 7 + this.height / 60);
    for (let i = 0; i < n; i++) {
      pos[i * 4 + 1] = -50;
      pos[i * 4 + 3] = -(Math.pow(Math.random(), 1.7) * spawn) - 1e-3;
      vel[i * 4 + 3] = Math.random();
    }
    this.sim.seed(ctx.renderer, [pos, vel]);
    this.state = "running";
    this.drainLeft = MAX_LIFE + 0.5;
    this.simTime = 0;
    this.level = Math.max(this.level, 0.001);
    if (this.points) this.points.visible = true;
    this.onsetFx();
    ctx.events.emit("eruptionStart");
    if (ctx.reduced) this.prewarm();
    return true;
  }

  stop() {
    if (this.state === "running") this.state = "draining";
  }

  /** Under reduced motion: run the plume forward and freeze it, so the still frame shows a formed geyser. */
  private prewarm() {
    if (!this.sim || !this.simMat) return;
    const u = this.simMat.uniforms;
    for (let i = 0; i < 48; i++) {
      this.simTime += 0.1;
      u.uDt.value = 0.1;
      u.uTime.value = this.simTime;
      u.uEmit.value = 1;
      this.sim.step(this.ctx.renderer);
    }
    this.level = 1;
  }

  private onsetFx() {
    const ctx = this.ctx;
    const o = this.origin;
    const cam = ctx.camera.camera.position;
    const dist = o.distanceTo(cam);
    if (!ctx.reduced && dist < 900) ctx.camera.shake(clamp(0.6 - dist / 1600, 0.12, 0.5));
    ctx.atmosphere.spiceBoost = 1;
    ctx.ground.stamp("crater", o.x, o.z, 9 + this.height * 0.03, 0.8);
    ctx.ground.stamp("shockwave", o.x, o.z, 40 + this.height * 0.2, 1);
    if (ctx.reduced) return;
    const t = ctx.time.time;
    const grains = byTier(this.q, [120, 260, 600, 800]);
    for (let i = 0; i < grains; i++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * 9;
      const out = rand(3, 14);
      ctx.sand.emit(t, o.x + Math.cos(a) * r, o.y + rand(0, 2), o.z + Math.sin(a) * r, Math.cos(a) * out, rand(16, 40), Math.sin(a) * out, rand(2.5, 4.5), rand(0.35, 0.8), 0, 0.25);
    }
    const dust = byTier(this.q, [10, 18, 34, 44]);
    for (let i = 0; i < dust; i++) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * 14;
      ctx.sand.emit(t + rand(0, 0.4), o.x + Math.cos(a) * r, o.y + rand(0, 4), o.z + Math.sin(a) * r, Math.cos(a) * rand(2, 9), rand(2, 8), Math.sin(a) * rand(2, 9), rand(4, 6.5), rand(5, 10), 1, 0.5, 0.42);
    }
  }

  /* ------------------------------------------------------------------ frame */

  /** The geyser at the end of the work zone: a ground point ahead of the camera, in view. */
  private workSpot(out: THREE.Vector3) {
    const ctx = this.ctx;
    const rect = ctx.canvas.getBoundingClientRect();
    const cam = ctx.camera.camera.position;
    const fwd = ctx.camera.forward(this.fwd);
    if (ctx.input.pick(rect.left + rect.width * 0.55, rect.top + rect.height * 0.6, out)) {
      const d = Math.hypot(out.x - cam.x, out.z - cam.z);
      if (d > 160 && d < 900) return out;
    }
    const x = cam.x + fwd.x * 340;
    const z = cam.z + fwd.z * 340;
    return out.set(x, ctx.ground.height(x, z), z);
  }

  update(f: Frame) {
    const ctx = this.ctx;
    // The end of the work zone.
    const work = f.scroll.sections.work;
    const inWork = !!work.el && work.visible > 0.04;
    const want = inWork && (this.workOn ? work.pinned > 0.86 : work.pinned > 0.9);
    if (want !== this.workOn) {
      this.workOn = want;
      if (want) {
        const p = this.workSpot(this.v);
        this.eruptAt(p.x, p.z, { height: 230, source: "work" });
      } else if (this.source === "work") this.stop();
    }
    // A hunt catch whose worm never surfaced (or surfaced elsewhere): erupt anyway after a moment.
    if (this.pendingHunt) {
      this.pendingHunt.t += f.dt;
      if (this.pendingHunt.t > 3.5) {
        const { x, z } = this.pendingHunt;
        this.pendingHunt = null;
        this.eruptAt(x, z, { height: 150, duration: 4.5, source: "hunt" });
      }
    }

    if (this.state === "idle" || !this.sim || !this.simMat || !this.mat) {
      claimGlow(ctx.ground, "eruption", false);
      return;
    }
    if (this.state === "running" && Number.isFinite(this.emitLeft)) {
      this.emitLeft -= f.dt;
      if (this.emitLeft <= 0) this.state = "draining";
    }
    if (this.state === "draining") {
      this.drainLeft -= f.dt;
      if (this.drainLeft <= 0) {
        this.state = "idle";
        this.level = 0;
        if (this.points) this.points.visible = false;
        this.glow?.set({ intensity: 0 });
        claimGlow(ctx.ground, "eruption", false);
        ctx.post.requestBloom("eruption", 0);
        return;
      }
    }
    const emitting = this.state === "running";
    this.level = f.reduced ? 1 : clamp(this.level + f.realDt * (emitting ? 1.5 : -1 / MAX_LIFE), 0, 1);

    this.updateVortex(f);
    if (!f.reduced && f.dt > 0) {
      const u = this.simMat.uniforms;
      this.simTime += f.dt;
      u.uDt.value = f.dt;
      u.uTime.value = this.simTime;
      u.uEmit.value = emitting ? 1 : 0;
      u.uPower.value = this.power;
      u.uHeight.value = this.height;
      u.uVent.value = 5 + this.height * 0.012;
      u.uFloor.value = -8;
      u.uWind.value.copy(ctx.atmosphere.uniforms.uWindVel.value);
      this.sim.step(ctx.renderer);
    }
    const mu = this.mat.uniforms;
    mu.tPos.value = this.sim.texture(0);
    mu.tVel.value = this.sim.texture(1);
    mu.uLevel.value = this.level;
    this.twinkle += f.dt;
    mu.uTwinkle.value = this.twinkle;

    // Light on the sand around the vent, and bloom for the glitter.
    const glow = this.glowDecal();
    const g = this.level * (emitting ? 1 : 0.6);
    glow.set({ x: this.origin.x, z: this.origin.z, width: this.height * 1.7, depth: this.height * 1.7, intensity: 2.4 * g });
    claimGlow(ctx.ground, "eruption", g > 0.01);
    ctx.post.requestBloom("eruption", 0.7 * this.level, 1.1);
  }

  /** Project the pointer onto the plane through the geyser that faces the camera: the centre of the stirring vortex. */
  private updateVortex(f: Frame) {
    const ctx = this.ctx;
    const u = this.simMat!.uniforms;
    const cam = ctx.camera.camera;
    const inp = f.input;
    const idle = (performance.now() / 1000 - inp.lastMoveTime) > 2.5;
    const target = inp.inside && inp.x >= 0 ? (idle ? 0.15 : 0.35 + Math.min(1.4, inp.speed / 700)) : 0;
    this.vortexOn += (target - this.vortexOn) * (1 - Math.exp(-f.realDt * 4));
    const n = cam.getWorldDirection(this.v2);
    this.ray.setFromCamera(inp.ndc, cam);
    const o = this.ray.ray.origin;
    const d = this.ray.ray.direction;
    const mid = this.v.copy(this.origin);
    mid.y += this.height * 0.45;
    const denom = d.dot(n);
    if (Math.abs(denom) < 1e-4) return;
    const t = mid.sub(o).dot(n) / denom;
    if (t <= 0) return;
    this.vortex.copy(o).addScaledVector(d, t).sub(this.origin);
    const dt = Math.max(f.realDt, 1e-3);
    this.stir.lerp(this.v.copy(this.vortex).sub(this.vortexPrev).divideScalar(dt).clampLength(0, 260), 1 - Math.exp(-f.realDt * 8));
    this.vortexPrev.copy(this.vortex);
    (u.uVortex.value as THREE.Vector4).set(this.vortex.x, this.vortex.y, this.vortex.z, this.vortexOn);
    (u.uVortexAxis.value as THREE.Vector3).copy(n);
    (u.uStir.value as THREE.Vector3).copy(this.stir).multiplyScalar(this.vortexOn > 0.05 ? 1 : 0);
    // The vortex widens with distance so it covers a similar share of the screen anywhere.
    u.uVortexR.value = clamp(t * 0.09, 14, 70);
  }

  setQuality(q: QualityBudget) {
    const resize = sideFor(q.gpuParticles) !== sideFor(this.q.gpuParticles);
    this.q = q;
    if (!resize) return;
    const was = this.state;
    const o = this.origin.clone();
    const left = this.emitLeft;
    this.teardown();
    this.state = "idle";
    if (was === "running") this.eruptAt(o.x, o.z, { height: this.height, power: this.power, duration: left, source: this.source });
  }

  dispose() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    if (!this.ctx) return;
    this.teardown();
    this.glow?.remove();
    this.glowTex?.dispose();
    claimGlow(this.ctx.ground, "eruption", false);
    this.ctx.post.requestBloom("eruption", 0);
  }
}
