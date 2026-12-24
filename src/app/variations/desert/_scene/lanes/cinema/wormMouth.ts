import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import { BODY_GLSL } from "./wormBody";

/*
 * The mouth (#4): three thick, lipped petals with ribbed inner faces; concentric rings of thin curved baleen-like
 * teeth that flex, counter-rotate and ripple inward like a swallowing throat; a spice glow deep in the throat with
 * motes drifting up out of it.
 *
 * Everything lives in head space: x, y across the mouth, +z out of it along the body's tangent, radius 1 at the rim.
 * DetailedWorm sets the head group's matrix (frame × head radius) each frame and drives the uniforms.
 */

const ROT_GLSL = /* glsl */ `
vec3 rotAxis(vec3 p, vec3 axis, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}
`;

/* ------------------------------------------------------------------ petals */

const PETAL_VERT = /* glsl */ `
uniform float uOpen;
uniform float uClose;
uniform float uTime;
uniform float uFlap;
attribute vec2 aUV;
attribute float aSide;
attribute vec2 aEdge;
attribute float aPetal;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLocal;
varying vec2 vUV;
varying float vSide;
${ROT_GLSL}

const float SPAN = 2.0944 - 0.075;

vec3 petalMid(float u, float v, float c) {
  float o = clamp(uOpen, 0.0, 1.0);
  float taper = 1.0 - 0.28 * u + (0.28 * u - 0.7 * pow(u, 1.35)) * o;
  float th = c + v * SPAN * 0.5 * taper;
  float rShut = 1.0 - 0.84 * pow(u, 2.3) + 0.07 * sin(3.14159 * u);
  float rOpen = 1.0 - 0.2 * pow(u, 1.6);
  float r = mix(rShut, rOpen, o);
  float edge = 1.0 - v * v;
  // Cupped across its width, and the tip hooks inward like a claw.
  r += 0.06 * edge * sin(3.14159 * u) * (0.4 + 0.6 * o);
  float z = mix(0.86, 1.32, o) * u + 0.05 * edge * u;
  vec3 hinge = vec3(cos(c), sin(c), 0.0);
  vec3 p = vec3(cos(th) * r, sin(th) * r, z) - hinge;
  vec3 axis = vec3(-sin(c), cos(c), 0.0);
  float alpha = uOpen * 1.95 - uClose * 1.25 + uFlap * sin(uTime * 0.7 + c * 2.3) * o;
  // Each petal bends along its length as it opens, so the open mouth flares like a flower.
  p = rotAxis(p, axis, alpha * (0.78 + 0.22 * u));
  p += hinge;
  // The tip hooks back toward the throat.
  vec3 inward = -normalize(vec3(p.xy, 0.0) + 1e-5);
  p += inward * 0.12 * pow(u, 3.0) * (0.3 + 0.7 * o);
  return p;
}

// Ribs on the inner face: ridges from hinge to tip, fading out at the lip.
float ribH(float u, float v) {
  float r = pow(0.5 + 0.5 * cos(v * 3.14159 * 9.0), 2.0);
  return 0.045 * r * smoothstep(0.0, 0.12, u) * (1.0 - 0.45 * u) * (1.0 - smoothstep(0.75, 0.95, abs(v)));
}

void main() {
  float c = aPetal * 2.0944 + 0.5236;
  float u = aUV.x;
  float v = aUV.y;
  float du = 0.012;
  float dv = 0.02;
  vec3 P = petalMid(u, v, c);
  vec3 Pu = petalMid(min(u + du, 1.0), v, c) - petalMid(max(u - du, 0.0), v, c);
  vec3 Pv = petalMid(u, min(v + dv, 1.0), c) - petalMid(u, max(v - dv, -1.0), c);
  vec3 n = normalize(cross(Pv, Pu));
  float lip = smoothstep(0.62, 1.0, abs(v)) + smoothstep(0.82, 1.0, u);
  float thick = 0.11 * (1.0 - 0.45 * u) + 0.05 * clamp(lip, 0.0, 1.0);
  vec3 pos;
  vec3 N;
  if (dot(aEdge, aEdge) > 0.0) {
    // The rolled lip: half a tube from the outer face round the edge to the inner face.
    vec3 out_ = normalize(normalize(Pu) * aEdge.x + normalize(Pv) * aEdge.y);
    float phi = aSide * 3.14159;
    vec3 dir = n * cos(phi) + out_ * sin(phi);
    pos = P + dir * thick * 0.5 + out_ * thick * 0.14;
    N = dir;
  } else if (aSide < 0.5) {
    pos = P + n * thick * 0.5;
    N = n;
  } else {
    // The inner face carries the ribs; tilt its normal across them.
    float h = ribH(u, v);
    float hv = (ribH(u, min(v + 0.01, 1.0)) - ribH(u, max(v - 0.01, -1.0))) / 0.02;
    pos = P - n * (thick * 0.5 + h);
    N = normalize(-n + normalize(Pv) * hv * 2.2 / max(length(Pv) / (2.0 * dv), 1e-3));
  }
  vLocal = pos;
  vUV = aUV;
  vSide = aSide;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * N);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PETAL_FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform vec3 uSkin;
uniform vec3 uSkinLight;
uniform vec3 uSandDust;
uniform vec3 uFlesh;
uniform vec3 uThroatCol;
uniform float uThroatGlow;
uniform vec3 uThroatPos;
uniform float uHeadR;
uniform float uFogScale;
uniform float uOpen;
uniform float uTime;
uniform vec3 uMoon1;
uniform vec2 uMoonLight;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLocal;
varying vec2 vUV;
varying float vSide;
${NOISE_GLSL}
${SKY_GLSL}
${BODY_GLSL}

void main() {
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  if (dot(N, V) < -0.2) N = -N;
  vec3 L = uSunDir;
  float u = vUV.x;
  float v = vUV.y;
  float inner = smoothstep(0.35, 0.65, vSide);
  float lipBand = 1.0 - abs(vSide - 0.5) * 2.0;
  lipBand = vSide > 0.001 && vSide < 0.999 ? max(lipBand, 0.35) : 0.0;

  // Throat light: falls on the faces that look into the mouth.
  vec3 toG = uThroatPos - vWorld;
  float gd = length(toG) / uHeadR;
  vec3 Lg = toG / max(length(toG), 1e-3);
  float gl = max(dot(N, Lg), 0.0) * uThroatGlow / (1.0 + gd * gd * 0.35) * smoothstep(0.05, 0.4, uOpen);

  vec3 col;
  float ndl = max(dot(N, L), 0.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float back = pow(max(dot(-V, L), 0.0), 4.0);
  if (inner > 0.5) {
    // Ribbed flesh: ridges run from the hinge to the tip, with fine folds between them.
    float ribs = pow(0.5 + 0.5 * cos(v * 3.14159 * 9.0), 3.0);
    float folds = vnoise(vec2(v * 40.0, u * 10.0)) * 0.5 + vnoise(vec2(v * 90.0, u * 26.0)) * 0.5;
    vec3 flesh = mix(uFlesh * 0.6, uFlesh * 1.9, ribs * 0.75 + folds * 0.25);
    flesh = mix(flesh, uSandDust * 0.7, smoothstep(0.75, 1.0, u) * 0.4);
    col = flesh * (uSunCol * ndl * 0.55 + uSkyAmb * 1.1 + uBounce * 0.4);
    col += flesh * uThroatCol * gl * (0.9 + 0.6 * ribs);
    vec3 H = normalize(Lg + V);
    col += uThroatCol * uThroatGlow * pow(max(dot(N, H), 0.0), 30.0) * 0.5 * ribs * smoothstep(0.05, 0.4, uOpen);
    col += uSunCol * fres * 0.25 * back;
  } else {
    // Armour on the outside: concentric ridges across the petal, grooves along it, sand in the creases.
    float q = fract(u * 4.2 + 0.15);
    float pr = plateR(q);
    float crev = smoothstep(-0.4, -0.95, pr);
    float groove = pow(0.5 + 0.5 * cos(v * 3.14159 * 5.0), 8.0);
    float mott = vnoise(vec2(v * 5.0, u * 4.0) + 3.0) * 0.6 + vnoise(vec2(v * 17.0, u * 13.0)) * 0.4;
    vec3 skin = mix(uSkin, uSkinLight, 0.25 + 0.5 * mott);
    float wear = smoothstep(0.7, 0.88, q) * (1.0 - smoothstep(0.9, 0.95, q));
    skin = mix(skin, uSkinLight * 1.2, wear * 0.5);
    float dust = clamp(crev * 0.7 + groove * 0.35 + smoothstep(0.3, 0.9, N.y) * 0.35, 0.0, 1.0);
    vec3 alb = mix(skin, uSandDust, dust * (0.6 + 0.4 * vnoise(vec2(v * 30.0, u * 20.0))));
    float ao = mix(1.0, 0.45, crev);
    col = alb * (uSunCol * ndl * mix(0.6, 1.0, ao) + (uSkyAmb * (0.62 + 0.38 * N.y) * 1.25 + uBounce * (0.55 - 0.45 * N.y)) * ao);
    col += uSunCol * fres * (0.02 + 0.38 * back) * ao;
  }
  // The rolled lip is paler, polished by sand.
  if (lipBand > 0.0) {
    vec3 lipCol = mix(uSkinLight * 1.15, uFlesh * 1.4, inner);
    vec3 lipLit = lipCol * (uSunCol * ndl * 0.85 + uSkyAmb * 1.2 + uBounce * 0.3) + lipCol * uThroatCol * gl * 0.6;
    col = mix(col, lipLit, lipBand * 0.7);
  }
  float night = smoothstep(2.4, 3.0, uTimeOfDay);
  if (night > 0.0) col += vec3(0.55, 0.65, 0.9) * fres * (0.15 + 1.8 * pow(max(dot(-V, uMoon1), 0.0), 2.0)) * night * uMoonLight.x;
  col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

/* ------------------------------------------------------------------ teeth */

const TOOTH_VERT = /* glsl */ `
uniform float uOpen;
uniform float uClose;
uniform float uTime;
uniform float uRings;
uniform float uGulp;
attribute vec4 aTooth;
varying vec3 vWorld;
varying vec3 vN;
varying float vDepth;
varying float vAlong;

void main() {
  float ring = aTooth.x;
  float rn = ring / max(uRings - 1.0, 1.0);
  float dirSpin = mod(ring, 2.0) < 0.5 ? 1.0 : -1.0;
  // Alternate rings turn slowly against each other.
  float a = aTooth.y + dirSpin * uTime * 0.07;
  // Every ring is rooted in the throat wall, each one further down.
  float rk = 0.84 - 0.1 * rn;
  float zk = -0.04 - 1.1 * rn;
  vec3 radial = vec3(cos(a), sin(a), 0.0);
  vec3 axial = vec3(0.0, 0.0, 1.0);
  // Each tooth leans sideways, alternating by ring, so the rings read as the blades of an iris.
  float twist = dirSpin * (0.42 + 0.16 * aTooth.w);
  vec3 inward = -radial * cos(twist) + vec3(-radial.y, radial.x, 0.0) * sin(twist);
  vec3 tang = cross(axial, inward);

  // A swallowing ripple runs inward through the rings; each tooth flexes with it.
  float ph = uTime * 1.5 - ring * 0.9 + aTooth.w * 0.8 + uGulp * 6.0;
  float flex = 0.3 * sin(ph);
  float open = clamp(uOpen, 0.0, 1.0);
  float psi0 = mix(-1.25, mix(0.55, 0.12, rn), open) + uClose * 0.95 + flex * 0.3;
  float k = mix(1.35, 1.05, rn) * (1.0 - uClose * 0.75) + flex;
  k = abs(k) < 0.02 ? 0.02 : k;
  float len = aTooth.z * (0.35 + 0.65 * open) * (1.0 + uClose * 0.7);

  float y = position.y;
  float psi = psi0 - k * y;
  vec2 c = len * vec2(sin(psi0) - sin(psi), cos(psi) - cos(psi0)) / k;
  vec3 dirY = inward * cos(psi) + axial * sin(psi);
  vec3 nrm = inward * -sin(psi) + axial * cos(psi);
  float w = pow(max(1.0 - y, 0.0), 0.7);
  float width = 0.022 * (1.0 - 0.25 * rn);
  float thick = 0.009;
  vec3 base = radial * rk + axial * zk;
  vec3 p = base + inward * c.x + axial * c.y + tang * position.x * w * width + nrm * position.z * w * thick;
  vec3 N = normalize(tang * position.x / width + nrm * position.z / thick + dirY * 0.15);
  vDepth = rn;
  vAlong = y;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * N);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const TOOTH_FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uThroatCol;
uniform float uThroatGlow;
uniform float uFogScale;
uniform float uOpen;
varying vec3 vWorld;
varying vec3 vN;
varying float vDepth;
varying float vAlong;
${SKY_GLSL}
void main() {
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  if (dot(N, V) < 0.0) N = -N;
  float ndl = max(dot(N, uSunDir), 0.0);
  float shade = mix(1.0, 0.25, smoothstep(0.0, 0.9, vDepth));
  // Dark roots, yellowed shafts, pale tips.
  vec3 bone = mix(vec3(0.14, 0.09, 0.06), vec3(0.5, 0.38, 0.24), smoothstep(0.0, 0.45, vAlong));
  bone = mix(bone, vec3(0.72, 0.6, 0.42), smoothstep(0.6, 1.0, vAlong));
  vec3 col = bone * (uSunCol * ndl * 0.32 + uSkyAmb * 1.1 + 0.01) * shade;
  // Thin and translucent: the throat glow shines through them.
  float edge = pow(1.0 - abs(dot(N, V)), 2.0);
  float glow = uThroatGlow * smoothstep(0.05, 0.4, uOpen) * (0.2 + 0.8 * smoothstep(0.1, 1.0, vDepth));
  col += uThroatCol * glow * (0.08 + 0.5 * edge) * (0.35 + 0.65 * vAlong);
  col += vec3(1.0, 0.85, 0.65) * edge * 0.05 * (1.0 - vDepth);
  col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

/* ------------------------------------------------------------------ throat glow core and motes */

const CORE_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}
`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uThroatCol;
uniform float uThroatGlow;
uniform float uOpen;
uniform float uTime;
varying vec2 vQ;
void main() {
  float r = length(vQ);
  float a = exp(-r * r * 4.0) * 0.45 + exp(-r * r * 26.0) * 0.6;
  a *= smoothstep(1.0, 0.7, r) * smoothstep(0.05, 0.45, uOpen) * (0.85 + 0.15 * sin(uTime * 1.7));
  vec3 col = uThroatCol * vec3(1.0, 1.15, 1.3) * uThroatGlow * a;
  gl_FragColor = vec4(col, 1.0);
}
`;

const MOTE_VERT = /* glsl */ `
uniform float uTime;
uniform float uPxScale;
uniform float uOpen;
uniform float uHeadR;
attribute vec4 aSeed;
varying float vA;
void main() {
  float life = 3.5 + aSeed.w * 3.0;
  float t = fract(uTime / life + aSeed.x);
  float ang = aSeed.y * 6.28318 + uTime * (0.25 + aSeed.z * 0.5) * (aSeed.w > 0.5 ? 1.0 : -1.0);
  float rad = 0.12 + 0.62 * sqrt(aSeed.z) * (1.0 - 0.3 * t);
  float z = mix(-3.6, 0.6, t);
  vec3 p = vec3(cos(ang) * rad, sin(ang) * rad, z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = (0.018 + 0.03 * aSeed.w) * uHeadR;
  gl_PointSize = clamp(size * uPxScale / max(-mv.z, 0.1), 1.0, 24.0);
  float tw = pow(0.5 + 0.5 * sin(uTime * (2.0 + aSeed.y * 5.0) + aSeed.x * 30.0), 2.0);
  vA = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.75, 1.0, t)) * smoothstep(0.1, 0.5, uOpen) * (0.4 + 0.6 * tw);
  gl_Position = projectionMatrix * mv;
}
`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uThroatCol;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, r);
  a = a * a * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uThroatCol * vec3(1.0, 1.25, 1.6) * a * 3.0, a);
}
`;

export interface MouthDetail {
  petalU: number;
  petalV: number;
  teethRings: number;
  /** Teeth on the outer ring; inner rings carry fewer. */
  teethOuter: number;
  motes: number;
}

export function mouthDetailFor(level: 0 | 1 | 2 | 3): MouthDetail {
  return [
    { petalU: 10, petalV: 10, teethRings: 4, teethOuter: 36, motes: 40 },
    { petalU: 14, petalV: 16, teethRings: 5, teethOuter: 48, motes: 90 },
    { petalU: 20, petalV: 22, teethRings: 7, teethOuter: 64, motes: 160 },
    { petalU: 26, petalV: 28, teethRings: 8, teethOuter: 76, motes: 240 },
  ][level] as MouthDetail;
}

function buildPetals(PU: number, PV: number) {
  const uv: number[] = [];
  const side: number[] = [];
  const edge: number[] = [];
  const petal: number[] = [];
  const index: number[] = [];
  const LIP = 5;
  for (let k = 0; k < 3; k++) {
    const push = (u: number, v: number, s: number, eu: number, ev: number) => {
      uv.push(u, v);
      side.push(s);
      edge.push(eu, ev);
      petal.push(k);
      return petal.length - 1;
    };
    const grid = (s: number) => {
      const first = petal.length;
      for (let i = 0; i <= PU; i++) for (let j = 0; j <= PV; j++) push(i / PU, -1 + (2 * j) / PV, s, 0, 0);
      for (let i = 0; i < PU; i++) {
        for (let j = 0; j < PV; j++) {
          const a = first + i * (PV + 1) + j;
          const b = a + 1;
          const c = a + PV + 1;
          const d = c + 1;
          if (s === 0) index.push(a, b, c, b, d, c);
          else index.push(a, c, b, b, c, d);
        }
      }
    };
    grid(0);
    grid(1);
    // Rolled lips along both sides and round the tip.
    const strip = (pts: [number, number][], eu: number, ev: number) => {
      const first = petal.length;
      for (const [u, v] of pts) for (let m = 0; m <= LIP; m++) push(u, v, m / LIP, eu, ev);
      for (let i = 0; i < pts.length - 1; i++) {
        for (let m = 0; m < LIP; m++) {
          const a = first + i * (LIP + 1) + m;
          const b = a + 1;
          const c = a + LIP + 1;
          const d = c + 1;
          index.push(a, c, b, b, c, d);
        }
      }
    };
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let i = 0; i <= PU; i++) {
      left.push([i / PU, -1]);
      right.push([i / PU, 1]);
    }
    const tip: [number, number][] = [];
    for (let j = 0; j <= PV; j++) tip.push([1, -1 + (2 * j) / PV]);
    strip(left, 0, -1);
    strip(right, 0, 1);
    strip(tip, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  const n = petal.length;
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("aUV", new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("aSide", new THREE.BufferAttribute(new Float32Array(side), 1));
  g.setAttribute("aEdge", new THREE.BufferAttribute(new Float32Array(edge), 2));
  g.setAttribute("aPetal", new THREE.BufferAttribute(new Float32Array(petal), 1));
  g.setIndex(index);
  return g;
}

/** A unit blade along +y (y 0 base to 1 tip), elliptical cross-section in x (width) and z (thickness). */
function buildToothBlade() {
  const AROUND = 6;
  const ALONG = 7;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= ALONG; i++) {
    const y = i / ALONG;
    for (let j = 0; j < AROUND; j++) {
      const a = (j / AROUND) * Math.PI * 2;
      pos.push(Math.cos(a), y, Math.sin(a));
    }
  }
  for (let i = 0; i < ALONG; i++) {
    for (let j = 0; j < AROUND; j++) {
      const a = i * AROUND + j;
      const b = i * AROUND + ((j + 1) % AROUND);
      const c = a + AROUND;
      const d = b + AROUND;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  return g;
}

export class WormMouth {
  /** Head space; DetailedWorm writes its matrix. */
  readonly group = new THREE.Group();
  readonly uniforms: Record<string, THREE.IUniform>;
  private petalGeo: THREE.BufferGeometry;
  private petalMat: THREE.ShaderMaterial;
  private teethGeo: THREE.InstancedBufferGeometry;
  private teethMat: THREE.ShaderMaterial;
  private teeth: THREE.Mesh;
  private coreGeo: THREE.PlaneGeometry;
  private coreMat: THREE.ShaderMaterial;
  private core: THREE.Mesh;
  private moteGeo: THREE.BufferGeometry;
  private moteMat: THREE.ShaderMaterial;
  private motes: THREE.Points;
  private petals: THREE.Mesh;

  constructor(atmosphere: AtmosphereUniforms, body: Record<string, THREE.IUniform>, pxScale: { value: number }, detail: MouthDetail) {
    this.group.matrixAutoUpdate = false;
    this.uniforms = {
      uOpen: { value: 0 },
      uClose: { value: 0 },
      uFlap: { value: 0.04 },
      uGulp: { value: 0 },
      uThroatPos: { value: new THREE.Vector3() },
      uHeadR: { value: 18 },
      uRings: { value: detail.teethRings },
      uSize: { value: 1.6 },
      uPxScale: pxScale,
    };
    const shared = {
      ...atmosphere,
      uSkin: body.uSkin,
      uSkinLight: body.uSkinLight,
      uSandDust: body.uSandDust,
      uFlesh: body.uFlesh,
      uThroatCol: body.uThroatCol,
      uThroatGlow: body.uThroatGlow,
      uFogScale: body.uFogScale,
      ...this.uniforms,
    };
    this.petalGeo = buildPetals(detail.petalU, detail.petalV);
    this.petalMat = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: PETAL_VERT, fragmentShader: PETAL_FRAG, side: THREE.DoubleSide });
    this.petals = new THREE.Mesh(this.petalGeo, this.petalMat);
    this.petals.frustumCulled = false;
    this.group.add(this.petals);

    this.teethGeo = buildToothBlade();
    this.setTeeth(detail);
    this.teethMat = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: TOOTH_VERT, fragmentShader: TOOTH_FRAG, side: THREE.DoubleSide });
    this.teeth = new THREE.Mesh(this.teethGeo, this.teethMat);
    this.teeth.frustumCulled = false;
    this.group.add(this.teeth);

    this.coreGeo = new THREE.PlaneGeometry(2, 2);
    this.coreMat = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.core = new THREE.Mesh(this.coreGeo, this.coreMat);
    this.core.position.set(0, 0, -2.6);
    this.core.frustumCulled = false;
    this.core.renderOrder = 3;
    this.group.add(this.core);

    this.moteGeo = new THREE.BufferGeometry();
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.motes = new THREE.Points(this.moteGeo, this.moteMat);
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 6;
    this.setMotes(detail.motes);
    this.group.add(this.motes);
  }

  private setTeeth(d: MouthDetail) {
    const data: number[] = [];
    for (let k = 0; k < d.teethRings; k++) {
      const n = Math.max(12, Math.round(d.teethOuter * (1 - (0.3 * k) / Math.max(d.teethRings - 1, 1))));
      for (let i = 0; i < n; i++) {
        const h = ((i * 7919 + k * 104729) % 997) / 997;
        const a = (i / n) * Math.PI * 2 + k * 0.37 + h * 0.05;
        const len = (0.3 + 0.3 * (k / Math.max(d.teethRings - 1, 1))) * (0.72 + 0.5 * h);
        data.push(k, a, len, h);
      }
    }
    this.teethGeo.setAttribute("aTooth", new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    this.teethGeo.instanceCount = data.length / 4;
    this.uniforms.uRings.value = d.teethRings;
  }

  private setMotes(n: number) {
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    this.moteGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.moteGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  }

  setDetail(d: MouthDetail) {
    const old = this.petalGeo;
    this.petalGeo = buildPetals(d.petalU, d.petalV);
    this.petals.geometry = this.petalGeo;
    old.dispose();
    this.setTeeth(d);
    this.setMotes(d.motes);
  }

  /** Hide the inner parts while the mouth is shut (they would be invisible anyway). */
  setOpen(open: number) {
    this.uniforms.uOpen.value = open;
    const vis = open > 0.015 || (this.uniforms.uClose.value as number) > 0.01;
    this.teeth.visible = vis;
    this.core.visible = vis;
    this.motes.visible = vis;
  }

  dispose() {
    this.petalGeo.dispose();
    this.petalMat.dispose();
    this.teethGeo.dispose();
    this.teethMat.dispose();
    this.coreGeo.dispose();
    this.coreMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
  }
}
