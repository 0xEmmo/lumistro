import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, type Shared } from "./common";

/* Sand: ballistic grains and slow dust, simulated on the GPU from their launch state. */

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
  col = mix(col, skyColor(-V), fogFactor(dist) * 0.9);
  gl_FragColor = vec4(col, a);
}
`;

export class Sand {
  readonly points: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private p0: Float32Array;
  private v0: Float32Array;
  private misc: Float32Array;
  private head = 0;
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private wrapped = false;
  readonly capacity: number;

  constructor(shared: Shared, capacity: number) {
    this.capacity = capacity;
    this.p0 = new Float32Array(capacity * 4);
    this.v0 = new Float32Array(capacity * 4);
    this.misc = new Float32Array(capacity * 4);
    for (let i = 0; i < capacity; i++) this.p0[i * 4 + 3] = -1e6;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(capacity * 3), 3));
    this.geo.setAttribute("aP0", new THREE.BufferAttribute(this.p0, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aV0", new THREE.BufferAttribute(this.v0, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aMisc", new THREE.BufferAttribute(this.misc, 4).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = {
      ...shared,
      uGravity: { value: 13 },
      uWindVel: { value: new THREE.Vector3(6, 0, 2) },
      uPxScale: { value: 500 },
      uDust: { value: new THREE.Color("#c3915f") },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SAND_VERT,
      fragmentShader: SAND_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** kind 0 = grain, 1 = dust puff, 2 = soft falling clump. */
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
    this.head = (i + 1) % this.capacity;
    if (this.head === 0) this.wrapped = true;
  }

  flush() {
    if (this.dirtyFrom < 0) return;
    const names = ["aP0", "aV0", "aMisc"] as const;
    for (const name of names) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      if (this.wrapped || this.dirtyTo < this.dirtyFrom) {
        attr.addUpdateRange(0, this.capacity * 4);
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

/* Spice: glittering motes that drift around the camera and catch the low sun. */

const SPICE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uPxScale;
uniform vec3 uDrift;
uniform float uSpiceBoost;
varying float vAlpha;
varying vec3 vWorld;
void main() {
  vec3 box = vec3(220.0, 70.0, 220.0);
  vec3 p = (aSeed.xyz - 0.5) * box;
  p += uDrift * uTime * (0.5 + aSeed.w);
  p.y += sin(uTime * 0.35 + aSeed.w * 6.28) * 2.5;
  vec3 rel = p - cameraPosition;
  rel = mod(rel + box * 0.5, box) - box * 0.5;
  rel.y = rel.y * 0.55 - 4.0;
  vec3 world = cameraPosition + rel;
  vWorld = world;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float depth = max(-mv.z, 0.1);
  float tw = 0.5 + 0.5 * sin(uTime * (1.5 + aSeed.w * 3.5) + aSeed.x * 40.0);
  tw = pow(tw, 3.0);
  float size = (0.1 + 0.16 * aSeed.y);
  gl_PointSize = clamp(size * uPxScale / depth, 1.2, 6.0) * (0.6 + 0.8 * tw);
  float near = smoothstep(3.0, 9.0, depth);
  float far = 1.0 - smoothstep(70.0, 110.0, depth);
  float show = step(aSeed.z, 0.55 + 0.45 * uSpiceBoost);
  vAlpha = near * far * (0.25 + 0.75 * tw) * show * (1.0 + 1.6 * uSpiceBoost);
  gl_Position = projectionMatrix * mv;
}
`;

const SPICE_FRAG = /* glsl */ `
uniform vec3 uSpice;
varying float vAlpha;
varying vec3 vWorld;
uniform vec3 uSunDir;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  float a = smoothstep(0.5, 0.0, r);
  a = a * a * vAlpha;
  if (a < 0.004) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  vec3 col = uSpice * (0.7 + 2.2 * fwd);
  gl_FragColor = vec4(col * a, a);
}
`;

export class Spice {
  readonly points: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;

  constructor(shared: Shared, count: number) {
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    this.uniforms = {
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uSpiceBoost: shared.uSpiceBoost,
      uPxScale: { value: 500 },
      uDrift: { value: new THREE.Vector3(2.4, 0.2, 0.9) },
      uSpice: { value: new THREE.Color("#ff7a1a").multiplyScalar(1.6) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SPICE_VERT,
      fragmentShader: SPICE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}

