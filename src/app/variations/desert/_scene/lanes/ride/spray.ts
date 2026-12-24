import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import type { ViewUniforms } from "../../core/types";

/*
 * The ride's sand spray: the bow wave, sand streaming off the worm's back and the veils it drags. A small GPU pool
 * like ctx.sand (launch state in attributes, motion solved in the vertex shader), but lit as sunlit grains: bright on
 * the side facing the sun, glowing when the sun is behind them. The shared pool shades every particle as dust in
 * shadow, which reads as dark specks when the low sun is behind the rider.
 */

const VERT = /* glsl */ `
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
  float kind = aMisc.y;
  float veil = step(0.5, kind);
  float k = max(aMisc.w, 0.001);
  float e = exp(-k * age);
  float travel = (1.0 - e) / k;
  vec3 p = aP0.xyz + aV0.xyz * travel;
  float g = mix(uGravity, uGravity * 0.12, veil);
  p.y -= g / k * (age - travel);
  p += uWindVel * mix(0.3, 0.8, veil) * age * age * 0.25;
  vWorld = p;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float size = aMisc.x * (1.0 + age * 0.6 * veil);
  gl_PointSize = clamp(size * uPxScale / max(-mv.z, 0.1), 1.0, 220.0);
  float t = age / life;
  vAlpha = smoothstep(0.0, mix(0.03, 0.2, veil), t) * (1.0 - smoothstep(0.5, 1.0, t)) * aMisc.z;
  vKind = kind;
  vSeed = fract(aP0.w * 7.31 + aMisc.x * 3.7);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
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
    a = smoothstep(0.5, 0.22, r);
  } else {
    a = exp(-r * r * 14.0) * smoothstep(0.5, 0.34, r);
    a *= 0.45 + 0.55 * vnoise(c * 5.0 + vSeed * 61.0);
  }
  a *= vAlpha;
  if (a < 0.004) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 alb = vec3(0.62, 0.3, 0.1) * (0.85 + 0.3 * vSeed);
  // The lit face when the sun is behind the viewer, the dark face (plus a forward-scatter glow) when it is ahead.
  float facing = 0.5 + 0.5 * dot(V, uSunDir);
  float scatter = pow(max(dot(-V, uSunDir), 0.0), 4.0);
  float veil = step(0.5, vKind);
  // Veils are thin: they take less of the direct light than a grain's lit face.
  vec3 col = alb * (uSunCol * (0.05 + 0.4 * facing * facing) * mix(1.0, 0.55, veil) + uSkyAmb * 1.4 + uBounce * 0.5);
  col += uSunCol * alb * scatter * mix(0.5, 0.7, veil);
  col = mix(col, hazeFog(-V), fogFactor(dist));
  gl_FragColor = vec4(col, a);
}
`;

const ATTRS = ["aP0", "aV0", "aMisc"] as const;

export class RideSpray {
  readonly points: THREE.Points;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private p0!: Float32Array;
  private v0!: Float32Array;
  private misc!: Float32Array;
  private cap = 0;
  private head = 0;
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private wrapped = false;

  constructor(atmosphere: AtmosphereUniforms, view: ViewUniforms, capacity: number) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...atmosphere, uGravity: { value: 13 }, uPxScale: view.uPxScale },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.geo = this.build(capacity);
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.name = "ride-spray";
  }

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

  setCapacity(capacity: number) {
    if (Math.floor(capacity) === this.cap) return;
    const old = this.geo;
    this.geo = this.build(capacity);
    this.points.geometry = this.geo;
    old.dispose();
  }

  /** Same arguments as ctx.sand.emit; kind 0 grain, 1 veil (a soft sheet of falling sand). */
  emit(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, drag: number, alpha = 1) {
    const i = this.head;
    const o = i * 4;
    const p0 = this.p0;
    const v0 = this.v0;
    const m = this.misc;
    p0[o] = x;
    p0[o + 1] = y;
    p0[o + 2] = z;
    p0[o + 3] = t;
    v0[o] = vx;
    v0[o + 1] = vy;
    v0[o + 2] = vz;
    v0[o + 3] = life;
    m[o] = size;
    m[o + 1] = kind;
    m[o + 2] = alpha;
    m[o + 3] = drag;
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyTo = i;
    this.head = (i + 1) % this.cap;
    if (this.head === 0) this.wrapped = true;
  }

  /** Upload this frame's launches. */
  flush() {
    if (this.dirtyFrom < 0) return;
    for (const name of ATTRS) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      if (this.wrapped || this.dirtyTo < this.dirtyFrom) attr.addUpdateRange(0, this.cap * 4);
      else attr.addUpdateRange(this.dirtyFrom * 4, (this.dirtyTo - this.dirtyFrom + 1) * 4);
      attr.needsUpdate = true;
    }
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
    this.wrapped = false;
  }

  dispose() {
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
