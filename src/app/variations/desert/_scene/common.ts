import * as THREE from "three";

/* ------------------------------------------------------------------ GLSL */

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm2(vec2 p) {
  return 0.6667 * vnoise(p) + 0.3333 * vnoise(p * 2.03 + 17.1);
}
`;

/**
 * Sky gradient, sun halo and the fog that dissolves the horizon into it. Every scene material includes this and
 * spreads ctx.atmosphere.uniforms into its own, so light, sky and fog stay in step (see core/atmosphere.ts).
 */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uGlow;
uniform vec3 uBelt;
uniform float uFogDensity;
uniform vec3 uFogColor;
uniform float uFogTint;
uniform float uTrance;
uniform float uTimeOfDay;

vec3 skyColor(vec3 dir) {
  float h = max(dir.y, 0.0);
  float t = pow(h, 0.42);
  vec3 col = mix(uHorizon, uZenith, t);
  vec2 dh = normalize(dir.xz + vec2(1e-5));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-5));
  float side = dot(dh, sh);
  col = mix(col, uGlow, pow(max(side, 0.0), 3.0) * (1.0 - t) * 0.8);
  col = mix(col, uBelt, pow(max(-side, 0.0), 2.0) * exp(-h * 16.0) * 0.4);
  float mu = max(dot(dir, uSunDir), 0.0);
  col += uSunCol * (0.035 * pow(mu, 5.0) + 0.09 * pow(mu, 32.0) + 0.3 * pow(mu, 420.0));
  return col;
}

// The sky without the sun's tight halo: the haze laid over solid things between us and the sun.
vec3 hazeColor(vec3 dir) {
  float mu = max(dot(dir, uSunDir), 0.0);
  return skyColor(dir) - uSunCol * (0.09 * pow(mu, 32.0) + 0.3 * pow(mu, 420.0));
}

float fogFactor(float d) {
  return 1.0 - exp(-pow(d * uFogDensity, 1.25));
}

// What solid things fade into with distance: the sky in that direction, tinted toward uFogColor by uFogTint.
vec3 skyFog(vec3 dir) {
  return mix(skyColor(dir), uFogColor, uFogTint);
}

// The same without the sun's tight halo, for things between the viewer and the sun.
vec3 hazeFog(vec3 dir) {
  return mix(hazeColor(dir), uFogColor, uFogTint);
}
`;

/** Asymmetric transverse dunes: a long windward slope, a sharp brink and a steep slip face. */
export const DUNE_GLSL = /* glsl */ `
uniform vec2 uSunH;
uniform float uSunTan;
uniform vec2 uWind1;
uniform vec2 uWind2;
uniform vec2 uWind3;

float profile(float ph, float crest) {
  if (ph < crest) {
    float t = ph / crest;
    return t * (1.5 - 0.5 * t);
  }
  float t = (ph - crest) / (1.0 - crest);
  return pow(1.0 - t, 1.6);
}

float duneSys(vec2 p, vec2 W, float lambda, float H, float crest, float warp, float seed, bool withShade, inout float shade) {
  vec2 q = p / lambda;
  float w = fbm2(q * 0.35 + seed) - 0.5;
  vec2 C = vec2(-W.y, W.x);
  float along = dot(p, C) / lambda;
  float s = dot(p, W) / lambda + w * warp + 0.22 * sin(along * 1.25 + seed);
  float ph = fract(s);
  float ridge = floor(s);
  float m = 0.45 + 0.55 * vnoise(vec2(along * 0.45, ridge * 3.7 + seed));
  float pr = profile(ph, crest);
  if (withShade) {
    float mc = ph >= crest ? m : 0.45 + 0.55 * vnoise(vec2(along * 0.45, (ridge - 1.0) * 3.7 + seed));
    float cosA = max(-dot(uSunH, W), 0.02);
    float dW = (ph >= crest ? ph - crest : ph + 1.0 - crest) * lambda;
    float dist = dW / cosA;
    float occ = H * mc - H * m * pr - dist * uSunTan;
    shade = max(shade, clamp(occ / (1.2 + 0.025 * dist), 0.0, 1.0));
  }
  return H * m * pr;
}

float duneHeight(vec2 p, bool withShade, inout float shade) {
  float h = duneSys(p, uWind1, 230.0, 30.0, 0.78, 1.5, 3.1, withShade, shade);
  h += duneSys(p, uWind2, 96.0, 7.5, 0.72, 1.1, 11.7, withShade, shade);
  h += duneSys(p, uWind3, 150.0, 9.0, 0.7, 1.2, 23.3, withShade, shade);
  h += 52.0 * (fbm2(p / 1100.0 + 5.3) - 0.5);
  return h;
}
`;

/* -------------------------------------------------------- JS mirrors */

const fract = (x: number) => x - Math.floor(x);

export function hash12(x: number, y: number) {
  let ax = fract(x * 0.1031);
  let ay = fract(y * 0.1031);
  let az = fract(x * 0.1031);
  const d = ax * (ay + 33.33) + ay * (az + 33.33) + az * (ax + 33.33);
  ax += d;
  ay += d;
  az += d;
  return fract((ax + ay) * az);
}

export function vnoise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy);
  const b = hash12(ix + 1, iy);
  const c = hash12(ix, iy + 1);
  const d = hash12(ix + 1, iy + 1);
  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uy;
}

export function fbm2(x: number, y: number) {
  return 0.6667 * vnoise(x, y) + 0.3333 * vnoise(x * 2.03 + 17.1, y * 2.03 + 17.1);
}

function profile(ph: number, crest: number) {
  if (ph < crest) {
    const t = ph / crest;
    return t * (1.5 - 0.5 * t);
  }
  const t = (ph - crest) / (1 - crest);
  return Math.pow(1 - t, 1.6);
}

function duneSys(x: number, z: number, wx: number, wz: number, lambda: number, H: number, crest: number, warp: number, seed: number) {
  const w = fbm2((x / lambda) * 0.35 + seed, (z / lambda) * 0.35 + seed) - 0.5;
  const along = (x * -wz + z * wx) / lambda;
  const s = (x * wx + z * wz) / lambda + w * warp + 0.22 * Math.sin(along * 1.25 + seed);
  const ph = fract(s);
  const m = 0.45 + 0.55 * vnoise(along * 0.45, Math.floor(s) * 3.7 + seed);
  return H * m * profile(ph, crest);
}

/** Terrain height at a world position, matching the vertex shader (without the worm's disturbance). */
export function duneHeight(x: number, z: number, w1: THREE.Vector2, w2: THREE.Vector2, w3: THREE.Vector2) {
  let h = duneSys(x, z, w1.x, w1.y, 230, 30, 0.78, 1.5, 3.1);
  h += duneSys(x, z, w2.x, w2.y, 96, 7.5, 0.72, 1.1, 11.7);
  h += duneSys(x, z, w3.x, w3.y, 150, 9, 0.7, 1.2, 23.3);
  h += 52 * (fbm2(x / 1100 + 5.3, z / 1100 + 5.3) - 0.5);
  return h;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
export const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const DEG = Math.PI / 180;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Particles per frame for a rate per second, with the remainder rounded at random. */
export const perFrame = (rate: number, dt: number) => {
  const n = rate * dt;
  return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
};
