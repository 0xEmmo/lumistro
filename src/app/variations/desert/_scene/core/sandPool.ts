import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL } from "../common";
import type { AtmosphereUniforms } from "./atmosphere";
import type { ViewUniforms } from "./types";

/*
 * The shared sand pool (ctx.sand): ballistic grains and slow dust, simulated on the GPU from their launch state.
 * Any system may emit into it. It is a ring buffer: when it is full the oldest particles are recycled.
 */

const SAND_VERT = /* glsl */ `
attribute vec4 aP0;
attribute vec4 aV0;
attribute vec4 aMisc;
uniform float uTime;
uniform float uGravity;
uniform vec3 uWindVel;
uniform float uPxScale;
varying float vAlpha;
varying float vKind;
varying float vSeed;
varying vec3 vWorld;
void main() {
  float age = uTime - aP0.w;
  float life = aV0.w;
  if (age < 0.0 || age > life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  // kind 0: grain, 1: dust that hangs and spreads, 2: a soft clump of falling sand
  float kind = aMisc.y;
  float dust = step(0.5, kind) * (1.0 - step(1.5, kind));
  float veil = step(1.5, kind);
  float k = max(aMisc.w, 0.001);
  float e = exp(-k * age);
  float travel = (1.0 - e) / k;
  vec3 p = aP0.xyz + aV0.xyz * travel;
  float g = mix(uGravity, uGravity * 0.04, dust);
  p.y -= g / k * (age - travel);
  p += uWindVel * mix(0.35, 0.9, dust) * age * age * 0.25;
  vWorld = p;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float grow = 1.0 + age * (0.55 * dust + 0.4 * veil);
  float size = aMisc.x * grow;
  gl_PointSize = clamp(size * uPxScale / max(-mv.z, 0.1), 1.0, 180.0);
  float t = age / life;
  float fadeIn = smoothstep(0.0, mix(0.04, 0.25, dust), t);
  float base = mix(mix(0.85, 0.3, veil), 0.3, dust);
  vAlpha = fadeIn * (1.0 - smoothstep(0.55, 1.0, t)) * base * aMisc.z;
  vKind = kind;
  vSeed = fract(aP0.w * 7.31 + aMisc.x * 3.7);
  gl_Position = projectionMatrix * mv;
}
`;

const SAND_FRAG = /* glsl */ `
uniform vec3 uDust;
varying float vAlpha;
varying float vKind;
varying float vSeed;
varying vec3 vWorld;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  float a;
  if (vKind < 0.5) {
    a = smoothstep(0.5, 0.3, r);
  } else {
    // A soft, torn puff: overlapping ones merge into a cloud instead of reading as discs.
    a = exp(-r * r * 18.0) * smoothstep(0.5, 0.36, r);
    a *= 0.5 + 0.5 * vnoise(c * 5.5 + vSeed * 61.0);
  }
  a *= vAlpha;
  if (a < 0.003) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  vec3 col = uDust * (0.32 + uSunCol * 0.07 + uSunCol * fwd * 0.4);
  col = mix(col, skyFog(-V), fogFactor(dist) * 0.9);
  gl_FragColor = vec4(col, a);
}
`;

/** Particle kinds for emit(). */
export const SAND_KIND = { grain: 0, dust: 1, clump: 2 } as const;

export class SandPool {
  readonly points: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private p0!: Float32Array;
  private v0!: Float32Array;
  private misc!: Float32Array;
  private head = 0;
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private wrapped = false;
  private cap = 0;

  constructor(atmosphere: AtmosphereUniforms, view: ViewUniforms, capacity: number) {
    this.uniforms = {
      ...atmosphere,
      uGravity: { value: 13 },
      uPxScale: view.uPxScale,
      uDust: { value: new THREE.Color("#c3915f") },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SAND_VERT,
      fragmentShader: SAND_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.geo = this.build(capacity);
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Particles the pool holds before it recycles the oldest. */
  get capacity() {
    return this.cap;
  }

  private build(capacity: number) {
    this.cap = Math.max(1, Math.floor(capacity));
    const n = this.cap;
    this.p0 = new Float32Array(n * 4);
    this.v0 = new Float32Array(n * 4);
    this.misc = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) this.p0[i * 4 + 3] = -1e6;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("aP0", new THREE.BufferAttribute(this.p0, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aV0", new THREE.BufferAttribute(this.v0, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aMisc", new THREE.BufferAttribute(this.misc, 4).setUsage(THREE.DynamicDrawUsage));
    this.head = 0;
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
    this.wrapped = false;
    return geo;
  }

  /** Resize the pool (drops live particles). The orchestrator calls this on a quality change. */
  setCapacity(capacity: number) {
    if (Math.floor(capacity) === this.cap) return;
    const old = this.geo;
    this.geo = this.build(capacity);
    this.points.geometry = this.geo;
    old.dispose();
  }

  /**
   * Launch one particle. `t` is the launch time in scene seconds (f.time; a little in the future delays it, a little
   * in the past spreads a frame's emission). Velocity in units/s, `life` in s, `size` in world units, `kind`
   * 0 grain / 1 dust puff / 2 soft falling clump, `drag` per second, `alpha` 0..1.
   */
  emit(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, drag: number, alpha = 1) {
    const i = this.head;
    const o = i * 4;
    this.p0[o] = x;
    this.p0[o + 1] = y;
    this.p0[o + 2] = z;
    this.p0[o + 3] = t;
    this.v0[o] = vx;
    this.v0[o + 1] = vy;
    this.v0[o + 2] = vz;
    this.v0[o + 3] = life;
    this.misc[o] = size;
    this.misc[o + 1] = kind;
    this.misc[o + 2] = alpha;
    this.misc[o + 3] = drag;
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyTo = i;
    this.head = (i + 1) % this.cap;
    if (this.head === 0) this.wrapped = true;
  }

  /** Upload this frame's launches. Called by the orchestrator once per frame. */
  flush() {
    if (this.dirtyFrom < 0) return;
    const names = ["aP0", "aV0", "aMisc"] as const;
    for (const name of names) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      if (this.wrapped || this.dirtyTo < this.dirtyFrom) {
        attr.addUpdateRange(0, this.cap * 4);
      } else {
        attr.addUpdateRange(this.dirtyFrom * 4, (this.dirtyTo - this.dirtyFrom + 1) * 4);
      }
      attr.needsUpdate = true;
    }
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
    this.wrapped = false;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
