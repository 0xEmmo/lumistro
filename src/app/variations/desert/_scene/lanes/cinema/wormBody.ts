import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";

/*
 * The detailed worm body (#4), built on the GPU.
 *
 * The CPU writes a short spine (SPINE_N samples of position, frame and ground height) into a float texture each
 * frame; the vertex shader sweeps the armoured tube along it. Vertex rows are clustered at every plate's lip so the
 * sawtooth silhouette stays crisp with few rows, and the fragment shader rebuilds an exact per-pixel normal from the
 * plate profile, the longitudinal grooves and a grit bump. Back faces are the throat: wet ribbed flesh that glows
 * spice-orange deeper down.
 *
 * Radius profile, in units of the body radius R:
 *   taper(s)         thin tail, full from s ≈ 0.3, a closed tip at s = 0
 *   plate(q)         each armour ring rises from its tucked trailing edge (q = 0) to a bulging leading lip (q ≈ 0.885)
 *                    and drops under the next ring: a sawtooth along the body
 *   grooves(θ)       shallow channels running the length of the body
 *   collar           the last stretch before the mouth is smooth, with a rolled rim the petals hinge on
 */

export const SPINE_N = 160;

/** Plate phases (0..1) of the vertex rows inside one plate, per quality level: dense around the lip. */
const ROW_Q: readonly (readonly number[])[] = [
  [0, 0.42, 0.78, 0.92],
  [0, 0.34, 0.66, 0.84, 0.93],
  [0, 0.26, 0.52, 0.74, 0.85, 0.92, 0.965],
  [0, 0.2, 0.42, 0.62, 0.77, 0.86, 0.92, 0.965],
];

export const BODY_GLSL = /* glsl */ `
// One armour ring: a long rise from the tucked trailing edge (q = 0) to a rounded crest near the leading edge,
// then a short steep fall into the narrow crevice under the next ring.
float plateR(float q) {
  float rise = 1.0 - pow(1.0 - min(q / 0.8, 1.0), 2.0);
  return -1.0 + 1.12 * rise - 1.12 * smoothstep(0.83, 1.0, q);
}
// Ring depth varies plate to plate; it blends into the next ring's depth in the crevice so the surface stays whole.
float plateDepthAt(float plate, float q, float base) {
  float a = 0.7 + 0.6 * fract(sin(plate * 12.9898 + 4.1) * 43758.5453);
  float b = 0.7 + 0.6 * fract(sin((plate + 1.0) * 12.9898 + 4.1) * 43758.5453);
  return base * mix(a, b, smoothstep(0.85, 1.0, q));
}
float taperR(float s) {
  float t = clamp(s / 0.32, 0.0, 1.0);
  float body = 0.1 + 0.9 * (1.0 - pow(1.0 - t, 2.2));
  return body * sqrt(smoothstep(0.0, 0.014, s));
}
// The collar before the mouth, c = 0 at the last plate to 1 at the rim.
float collarR(float c) {
  return 0.02 * sin(3.14159 * c) + 0.045 * smoothstep(0.7, 1.0, c);
}
float grooveR(float th, float count) {
  float g = 0.5 + 0.5 * cos(6.28318 * th * count);
  return pow(g, 7.0);
}
`;

const VERT = /* glsl */ `
uniform sampler2D uSpine;
uniform float uR;
uniform float uPlates;
uniform float uHeadS;
uniform float uPlateDepth;
uniform float uGrooves;
uniform float uGrooveDepth;
uniform float uBodyLen;
uniform float uTime;
uniform float uPeri;
attribute float aPQ;
attribute float aTheta;
varying vec3 vWorld;
varying vec3 vRad;
varying vec3 vT;
varying float vPQ;
varying float vTheta;
varying float vS;
varying float vRbase;
varying float vTaperSlope;
varying float vAbove;
${BODY_GLSL}

const int SN = ${SPINE_N};

vec4 sp(int i, int row) {
  return texelFetch(uSpine, ivec2(clamp(i, 0, SN - 1), row), 0);
}

vec3 catmull(vec3 p0, vec3 p1, vec3 p2, vec3 p3, float t) {
  vec3 a = 2.0 * p1;
  vec3 b = p2 - p0;
  vec3 c = 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3;
  vec3 d = -p0 + 3.0 * p1 - 3.0 * p2 + p3;
  return 0.5 * (a + b * t + c * t * t + d * t * t * t);
}

void main() {
  float s;
  bool collar = aPQ > uPlates;
  if (collar) s = uHeadS + (1.0 - uHeadS) * (aPQ - uPlates);
  else s = aPQ / uPlates * uHeadS;

  // Peristalsis: a slow wave of contraction travels from head to tail; the plates bunch and stretch with it.
  float wave = sin(6.28318 * (s * 4.5 + uTime * 0.16));
  float sAx = clamp(s + uPeri * 0.0035 * wave, 0.0, 1.0);

  float f = sAx * float(SN - 1);
  int i1 = int(floor(f));
  float t = f - float(i1);
  vec4 a0 = sp(i1 - 1, 0);
  vec4 a1 = sp(i1, 0);
  vec4 a2 = sp(i1 + 1, 0);
  vec4 a3 = sp(i1 + 2, 0);
  vec3 P = catmull(a0.xyz, a1.xyz, a2.xyz, a3.xyz, t);
  float ground = mix(a1.w, a2.w, t);
  vec4 t1 = sp(i1, 1);
  vec4 t2 = sp(i1 + 1, 1);
  vec3 T = normalize(mix(t1.xyz, t2.xyz, t));
  float bulge = mix(t1.w, t2.w, t);
  vec3 N = mix(sp(i1, 2).xyz, sp(i1 + 1, 2).xyz, t);
  N = normalize(N - T * dot(N, T));
  vec3 B = cross(T, N);

  float th = aTheta * 6.28318;
  vec3 rad = N * cos(th) + B * sin(th);

  float taper = taperR(s);
  float e = 0.004;
  vTaperSlope = (taperR(s + e) - taperR(max(s - e, 0.0))) / (2.0 * e) / uBodyLen * uR;
  float r = taper;
  if (collar) {
    r *= 1.0 + collarR(aPQ - uPlates);
  } else {
    float q = fract(aPQ);
    float plate = floor(aPQ);
    if (aPQ >= uPlates - 0.0001) {
      q = 1.0;
      plate = uPlates - 1.0;
    }
    r *= 1.0 + plateDepthAt(plate, q, uPlateDepth) * plateR(q);
  }
  r *= 1.0 - uGrooveDepth * grooveR(aTheta, uGrooves) * smoothstep(0.08, 0.2, s);
  r *= (1.0 + uPeri * 0.022 * wave) * bulge;
  r *= uR;

  vec3 world = P + rad * r;
  vWorld = world;
  vRad = rad;
  vT = T;
  vPQ = aPQ;
  vTheta = aTheta;
  vS = s;
  vRbase = taper * bulge * uR;
  vAbove = world.y - ground;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uR;
uniform float uPlates;
uniform float uHeadS;
uniform float uPlateDepth;
uniform float uGrooves;
uniform float uGrooveDepth;
uniform float uBodyLen;
uniform float uTime;
uniform float uFogScale;
uniform float uDetail;
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform vec3 uSkin;
uniform vec3 uSkinLight;
uniform vec3 uSandDust;
uniform vec3 uFlesh;
uniform vec3 uThroatCol;
uniform float uThroatGlow;
uniform vec3 uMoon1;
uniform vec2 uMoonLight;
varying vec3 vWorld;
varying vec3 vRad;
varying vec3 vT;
varying float vPQ;
varying float vTheta;
varying float vS;
varying float vRbase;
varying float vTaperSlope;
varying float vAbove;
${NOISE_GLSL}
${SKY_GLSL}
${BODY_GLSL}

float n2(vec2 p) { return vnoise(p); }

void main() {
  bool collar = vPQ > uPlates;
  float q = collar ? 0.5 : fract(vPQ);
  float plate = floor(vPQ);
  float th = vTheta;
  vec3 T = normalize(vT);
  vec3 rad = normalize(vRad - T * dot(vRad, T));
  vec3 C = cross(T, rad);

  // Surface coordinates in body radii: around (a) and along (l).
  float circ = 6.28318;
  vec2 uvR = vec2(th * circ, vS * uBodyLen / uR);

  // Analytic slope of the radius along the body and around it.
  float R = vRbase;
  float dqdl = uPlates / (uHeadS * uBodyLen);
  float e = 0.004;
  float drdl = vTaperSlope;
  if (!collar) drdl += R * plateDepthAt(plate, q, uPlateDepth) * (plateR(min(q + e, 1.0)) - plateR(max(q - e, 0.0))) / (2.0 * e) * dqdl;
  float gr = grooveR(th, uGrooves);
  float grooveMask = smoothstep(0.08, 0.2, vS);
  float drdth = -R * uGrooveDepth * grooveMask * (grooveR(th + 0.002, uGrooves) - grooveR(th - 0.002, uGrooves)) / (0.004 * circ);
  vec3 N = normalize(rad - T * drdl - C * drdth / max(R, 1e-3));

  // The crest of each ring is worn smooth by the sand; the rest is pitted and scored.
  float wearBand = smoothstep(0.55, 0.74, q) * (1.0 - smoothstep(0.84, 0.9, q));
  if (uDetail > 0.5) {
    vec2 bp = uvR * vec2(7.0, 7.0);
    float h0 = n2(bp) * 0.55 + n2(bp * 3.3 + 7.0) * 0.45;
    float hx = n2(bp + vec2(0.05, 0.0)) * 0.55 + n2((bp + vec2(0.05, 0.0)) * 3.3 + 7.0) * 0.45;
    float hy = n2(bp + vec2(0.0, 0.05)) * 0.55 + n2((bp + vec2(0.0, 0.05)) * 3.3 + 7.0) * 0.45;
    // Striations run along the body, across the rings.
    float sc = n2(vec2(uvR.x * 46.0, uvR.y * 2.0 + plate * 3.0));
    float scx = n2(vec2((uvR.x + 0.012) * 46.0, uvR.y * 2.0 + plate * 3.0));
    float amp = mix(0.55, 0.22, wearBand);
    N = normalize(N + (C * ((hx - h0) * 7.0 + (scx - sc) * 1.4) + T * (hy - h0) * 7.0) * amp * 0.5);
  }

  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = uSunDir;

  if (gl_FrontFacing) {
    // ---------------------------------------------------------------- armour
    // The narrow crevice where one ring tucks under the next.
    float crevice = collar ? 0.0 : max(smoothstep(0.88, 0.99, q), 1.0 - smoothstep(0.0, 0.16, q));
    float hp = hash12(vec2(plate, 3.7));
    float mott = n2(uvR * vec2(0.8, 0.3) + plate * 0.37) * 0.55 + n2(uvR * vec2(2.6, 1.4)) * 0.45;
    vec3 skin = mix(uSkin, uSkinLight, smoothstep(0.2, 0.85, mott) * 0.75);
    skin *= 0.82 + 0.32 * hp;
    // Dark pits and weathered blotches.
    float pits = smoothstep(0.72, 0.86, n2(uvR * 15.0 + plate));
    skin *= 1.0 - 0.45 * pits * (1.0 - wearBand);
    skin = mix(skin, uSkinLight * 1.12, wearBand * (0.35 + 0.35 * n2(uvR * vec2(34.0, 3.0))));
    // Sand packs into the crevices and grooves, and lies on anything facing up.
    float dustTop = smoothstep(0.5, 0.95, N.y + 0.5 * (n2(uvR * 1.7 + 11.0) - 0.5));
    float dustGroove = gr * grooveMask;
    // Big irregular patches decide where sand has stuck at all.
    float stick = smoothstep(0.38, 0.7, n2(uvR * vec2(0.9, 0.45) + 5.0) * 0.65 + n2(uvR * vec2(3.0, 1.6)) * 0.35);
    float dust = clamp(crevice * (0.3 + 0.45 * stick) + dustGroove * 0.12 * stick + dustTop * 0.35 * stick, 0.0, 1.0);
    // Sand clings near the surface the body has just left.
    float nearSand = 1.0 - smoothstep(0.0, uR * 1.3, vAbove + uR * 0.35 * (n2(uvR * 2.0) - 0.5));
    vec3 alb = mix(skin, uSandDust * 0.8, clamp(dust, 0.0, 1.0));
    alb = mix(alb, uSandDust * 0.85, nearSand * 0.8);

    float ao = mix(1.0, 0.22, crevice) * mix(1.0, 0.65, dustGroove);
    float ndl = max(dot(N, L), 0.0);
    vec3 col = alb * uSunCol * ndl * 0.85 * mix(0.35, 1.0, ao);
    col += alb * (uSkyAmb * (0.6 + 0.4 * N.y) * 1.2 + uBounce * (0.5 - 0.45 * N.y)) * ao;
    // A dull sheen on the worn crests.
    vec3 H = normalize(L + V);
    col += uSunCol * pow(max(dot(N, H), 0.0), 28.0) * 0.035 * wearBand * ao;
    // Backlit: a hot thin rim where the low sun grazes the silhouette.
    float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float back = pow(max(dot(-V, L), 0.0), 4.0);
    col += uSunCol * fres * (0.02 + 0.38 * back) * ao;
    // Moonlight rims the silhouette at night.
    float night = smoothstep(2.4, 3.0, uTimeOfDay);
    if (night > 0.0) {
      float mback = pow(max(dot(-V, uMoon1), 0.0), 2.0);
      col += vec3(0.55, 0.65, 0.9) * fres * (0.15 + 1.8 * mback) * night * uMoonLight.x;
    }
    col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  } else {
    // ---------------------------------------------------------------- throat
    vec3 Ni = -N;
    float depth = (1.0 - vS) * uBodyLen / uR;
    float rib = collar ? 0.5 : smoothstep(-0.6, 0.2, plateR(q));
    float folds = n2(vec2(th * 26.0, depth * 3.0)) * 0.5 + n2(vec2(th * 70.0, depth * 9.0)) * 0.5;
    vec3 flesh = mix(uFlesh * 0.55, uFlesh * 1.6, rib * 0.7 + folds * 0.3);
    float outside = 1.0 - smoothstep(0.0, 1.8, depth);
    float ndl = max(dot(Ni, L), 0.0);
    vec3 col = flesh * (uSunCol * ndl * 0.3 * outside + uSkyAmb * (0.25 + 0.9 * outside) + 0.01);
    // Spice glow deep in the throat, pulsing slowly, brightest on the rib crests: dark red near the mouth,
    // burning orange further down.
    float deep = 1.0 - exp(-max(depth - 0.5, 0.0) / 3.5);
    float pulse = 0.82 + 0.18 * sin(uTime * 1.7 - depth * 1.1);
    vec3 hue = mix(uThroatCol * vec3(0.8, 0.4, 0.3), uThroatCol * vec3(1.0, 1.15, 1.25), smoothstep(2.0, 9.0, depth));
    vec3 glow = hue * uThroatGlow * deep * deep * pulse * (0.12 + 0.88 * rib * rib + 0.2 * folds);
    col += glow;
    // Wet highlights catching the glow from further down.
    vec3 Lg = normalize(-T);
    vec3 Hg = normalize(Lg + V);
    col += uThroatCol * uThroatGlow * pow(max(dot(Ni, Hg), 0.0), 24.0) * 0.6 * smoothstep(0.2, 2.0, depth);
    col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0) * 0.6);
    gl_FragColor = vec4(col, 1.0);
  }
}
`;

export interface BodyDetail {
  /** Armour plates along the body. */
  plates: number;
  /** 0..3: rows per plate (see ROW_Q). */
  rowLevel: 0 | 1 | 2 | 3;
  /** Vertices around the body. */
  segments: number;
  /** Fragment detail (grit bump). */
  detail: boolean;
}

export function bodyDetailFor(level: 0 | 1 | 2 | 3): BodyDetail {
  return [
    { plates: 28, rowLevel: 0, segments: 24, detail: false },
    { plates: 34, rowLevel: 1, segments: 32, detail: true },
    { plates: 40, rowLevel: 2, segments: 48, detail: true },
    { plates: 46, rowLevel: 3, segments: 64, detail: true },
  ][level] as BodyDetail;
}

/** The body mesh and its spine texture. DetailedWorm drives it. */
export class WormBody {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** RGBA float, SPINE_N × 4: (P, ground), (T, bulge), (N, 0), (0). */
  readonly spineData: Float32Array;
  private spineTex: THREE.DataTexture;
  private geo: THREE.BufferGeometry;
  plates = 46;
  headS = 1;

  constructor(atmosphere: AtmosphereUniforms, detail: BodyDetail) {
    this.spineData = new Float32Array(SPINE_N * 4 * 4);
    this.spineTex = new THREE.DataTexture(this.spineData, SPINE_N, 4, THREE.RGBAFormat, THREE.FloatType);
    this.spineTex.minFilter = THREE.NearestFilter;
    this.spineTex.magFilter = THREE.NearestFilter;
    this.spineTex.generateMipmaps = false;
    this.spineTex.needsUpdate = true;
    this.uniforms = {
      ...atmosphere,
      uSpine: { value: this.spineTex },
      uR: { value: 18 },
      uPlates: { value: 46 },
      uHeadS: { value: 0.98 },
      uPlateDepth: { value: 0.055 },
      uGrooves: { value: 14 },
      uGrooveDepth: { value: 0.018 },
      uBodyLen: { value: 342 },
      uPeri: { value: 1 },
      uFogScale: { value: 1 },
      uDetail: { value: detail.detail ? 1 : 0 },
      uSkin: { value: new THREE.Color("#2a2119") },
      uSkinLight: { value: new THREE.Color("#5a4838") },
      uSandDust: { value: new THREE.Color("#c09163") },
      uFlesh: { value: new THREE.Color("#4d2620") },
      uThroatCol: { value: new THREE.Color(1.0, 0.3, 0.05) },
      uThroatGlow: { value: 1.5 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
    });
    this.geo = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.setDetail(detail);
  }

  get spineTexture() {
    return this.spineTex;
  }

  setDetail(d: BodyDetail) {
    this.plates = d.plates;
    this.headS = 1 - 0.75 / d.plates;
    this.uniforms.uPlates.value = d.plates;
    this.uniforms.uHeadS.value = this.headS;
    this.uniforms.uDetail.value = d.detail ? 1 : 0;
    const qs = ROW_Q[d.rowLevel];
    const pq: number[] = [];
    for (let k = 0; k < d.plates; k++) for (const q of qs) pq.push(k + q);
    pq.push(d.plates);
    // The collar: a few rows from the last plate to the rim.
    for (const c of [0.3, 0.6, 0.82, 0.94, 1]) pq.push(d.plates + c);
    const rows = pq.length;
    const NA = d.segments;
    const count = rows * (NA + 1);
    const aPQ = new Float32Array(count);
    const aTheta = new Float32Array(count);
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j <= NA; j++) {
        const o = i * (NA + 1) + j;
        aPQ[o] = pq[i];
        aTheta[o] = j / NA;
      }
    }
    const index: number[] = [];
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < NA; j++) {
        const a = i * (NA + 1) + j;
        const b = a + 1;
        const c = a + NA + 1;
        const e = c + 1;
        index.push(a, b, c, b, e, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    // three needs a position attribute to size the draw; the shader ignores it.
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute("aPQ", new THREE.BufferAttribute(aPQ, 1));
    geo.setAttribute("aTheta", new THREE.BufferAttribute(aTheta, 1));
    geo.setIndex(index);
    const old = this.geo;
    this.geo = geo;
    this.mesh.geometry = geo;
    old.dispose();
  }

  /** Mark the spine data as changed (call after writing spineData). */
  commitSpine() {
    this.spineTex.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
    this.spineTex.dispose();
  }
}

/* ------------------------------------------------------------------ JS mirrors (coarse, for emitters) */

export function taperR(s: number) {
  const t = Math.min(Math.max(s / 0.32, 0), 1);
  const body = 0.1 + 0.9 * (1 - Math.pow(1 - t, 2.2));
  const e = Math.min(Math.max(s / 0.014, 0), 1);
  return body * Math.sqrt(e * e * (3 - 2 * e));
}
