import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL } from "../../common";
import { dirFromAngles, type AtmosphereUniforms } from "../../core/atmosphere";
import { NOISE3_GLSL } from "./glsl";

/*
 * The sky dome (#9): the atmosphere's gradient (shared with the fog, so the horizon always melts into the haze),
 * plus what only the sky has:
 * - the sun disc, sized and coloured per preset, squashed and banded when it sits on the horizon at dusk;
 * - two moons with phases, maria, craters and earthshine (the big one is huge at night);
 * - procedural stars in three layers that twinkle harder near the horizon, and a faint Milky Way with dust lanes;
 * - under spice vision (uTrance) the stars and the Milky Way show through the day, a halo rings the sun.
 * Moons hide the stars behind them. Golden-hour moons (phase < 0) keep the original pale look.
 */

const DEG = Math.PI / 180;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  vec4 clip = projectionMatrix * viewMatrix * wp;
  gl_Position = clip.xyww;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uMoon1;
uniform vec3 uMoon2;
uniform vec2 uMoonSize;
uniform vec2 uMoonPhase;
uniform vec2 uMoonLight;
uniform float uSunSize;
uniform float uStars;
uniform float uTime;
uniform vec3 uDiscCol;
uniform vec3 uCorona;
uniform float uDiscFlat;
uniform float uDiscBands;
uniform float uMilky;
uniform float uMoonGlow;
uniform float uHaloCut;
uniform float uPixAngle;
uniform vec3 uGalN;
uniform vec3 uGalC;
uniform vec3 uFlash;
varying vec3 vDir;
${NOISE_GLSL}
${NOISE3_GLSL}
${SKY_GLSL}

#ifndef STAR_LAYERS
#define STAR_LAYERS 3
#endif

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 starTint(float h) {
  vec3 c = mix(vec3(0.66, 0.76, 1.0), vec3(1.0, 0.98, 0.94), smoothstep(0.0, 0.4, h));
  return mix(c, vec3(1.0, 0.78, 0.55), smoothstep(0.72, 0.97, h));
}

// One layer of stars: a 3D grid of cells around the viewer, at most one star per cell, kept away from the cell
// walls so its glow is never cut. The glow is at least ~one pixel wide and keeps its flux, so stars never shimmer.
vec3 starLayer(vec3 dir, float scale, float density, float sigma, float bright, float twinkle) {
  vec3 p = dir * scale;
  vec3 cell = floor(p);
  if (hash13(cell + 0.37) > density) return vec3(0.0);
  vec3 r = hash33(cell + 17.3);
  vec3 sp = cell + 0.25 + 0.5 * r;
  vec3 d3 = p - sp;
  float d2 = dot(d3, d3);
  float s = max(sigma, uPixAngle * scale * 0.7);
  if (d2 > 9.0 * s * s) return vec3(0.0);
  float flux = (sigma * sigma) / (s * s);
  float m = hash13(cell + 41.7);
  float b = bright * (0.12 + 5.0 * pow(m, 7.0));
  float tw = 1.0 + twinkle * sin(uTime * (2.5 + 9.0 * r.x) + r.y * 40.0) * (0.55 + 0.45 * sin(uTime * (0.9 + 2.3 * r.z) + r.x * 9.0));
  return starTint(r.z) * b * flux * max(tw, 0.0) * exp(-d2 / (s * s));
}

vec3 milkyWay(vec3 dir) {
  float b = dot(dir, uGalN);
  float band = exp(-b * b / 0.03);
  if (band < 0.01) return vec3(0.0);
  float core = pow(max(dot(dir, uGalC), 0.0), 5.0);
  float n = fbm3(dir * 7.0 + 2.0);
  float clouds = fbm3(dir * 22.0 + 9.0);
  float glow = band * (0.5 + 0.6 * n) * (0.45 + 1.1 * clouds * clouds);
  float lanes = smoothstep(0.52, 0.7, fbm3(dir * 11.0 + 31.0)) * exp(-b * b / 0.0025);
  glow *= 1.0 - 0.75 * lanes;
  glow *= 0.55 + 1.6 * core;
  return mix(vec3(0.68, 0.76, 1.0), vec3(1.0, 0.88, 0.74), core) * glow;
}

// Golden-hour moons: the original pale disc lit by the real sun.
vec3 dayMoon(vec3 dir, vec3 m, float rad, float intensity, vec3 col) {
  float c = dot(dir, m);
  float ang = acos(clamp(c, -1.0, 1.0));
  if (ang > rad * 1.2) return col;
  vec3 right = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, m);
  vec2 q = vec2(dot(dir, right), dot(dir, up)) / rad;
  float r2 = dot(q, q);
  float z = sqrt(max(1.0 - r2, 0.0));
  vec3 n = normalize(right * q.x + up * q.y - m * z);
  float lit = smoothstep(-0.05, 0.25, dot(n, uSunDir));
  float crater = 0.85 + 0.15 * vnoise(q * 3.0 + m.xy * 40.0);
  float edge = 1.0 - smoothstep(0.92, 1.0, sqrt(r2));
  vec3 moonCol = vec3(1.0, 0.97, 0.93) * (0.12 + 0.75 * lit) * crater * intensity;
  return mix(col, max(col, moonCol * (0.55 + 0.45 * col)), edge * 0.5);
}

// A moon with a phase (0 new, 0.25 first quarter, 0.5 full): added over the sky, so a daytime moon washes out and
// its dark limb is sky-coloured; at night its unlit face still shows a little earthshine and hides the stars.
vec3 phaseMoon(vec3 dir, vec3 m, float rad, float phase, float intensity, float seed, inout float occ) {
  float c = dot(dir, m);
  float ang = acos(clamp(c, -1.0, 1.0));
  float aa = max(uPixAngle * 1.3, rad * 0.006);
  if (ang > rad + 3.0 * aa) return vec3(0.0);
  vec3 right = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, m);
  vec2 q = vec2(dot(dir, right), dot(dir, up)) / rad;
  float r2 = dot(q, q);
  float r = sqrt(r2);
  float mask = 1.0 - smoothstep(1.0 - aa / rad, 1.0 + aa / rad, r);
  float z = sqrt(max(1.0 - r2, 0.0));
  vec3 nl = vec3(q, z);
  vec3 n = normalize(right * q.x + up * q.y - m * z);
  vec3 L = normalize(m * cos(phase * 6.2832) + right * sin(phase * 6.2832));
  float ndl = dot(n, L);
  float lit = smoothstep(-0.05, 0.14, ndl);
  vec3 lp = nl * 1.7 + seed;
  float maria = smoothstep(0.45, 0.68, fbm3(lp * 1.25));
  float fine = fbm3(lp * 6.5 + 4.0);
  float alb = (1.0 - 0.42 * maria) * (0.84 + 0.3 * fine);
  // Craters: bowls with bright rims, foreshortened toward the limb, shaded by the terminator light.
  vec2 cq = q / (0.45 + 0.55 * z) * 3.4 + seed * 5.0;
  vec2 ci = floor(cq);
  vec2 cf = fract(cq);
  float rim = 0.0;
  float bowl = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 h = vec2(hash12(ci + o + 3.1), hash12(ci + o + 7.9));
      float cr = 0.12 + 0.3 * hash12(ci + o + 11.3);
      float d = length(o + h - cf) / cr;
      rim += exp(-pow((d - 1.0) * 5.0, 2.0)) * 0.5;
      bowl += (1.0 - smoothstep(0.0, 1.0, d)) * 0.35;
    }
  }
  float relief = mix(1.0, 1.0 + 0.9 * (1.0 - smoothstep(0.0, 0.5, abs(ndl))), 0.5);
  alb *= (1.0 - bowl * 0.55) * (1.0 + rim * 0.5 * relief);
  float shade = lit * (0.82 + 0.18 * z);
  float earth = 0.022;
  vec3 col = vec3(1.0, 0.965, 0.92) * alb * (shade + earth) * intensity * 2.3;
  occ = max(occ, mask * smoothstep(0.0, 0.25, intensity));
  return col * mask;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 base = skyColor(dir);
  // At night the key light is the moon: keep its halo tighter than the sun's wide one.
  if (uHaloCut > 0.0) base -= uSunCol * 0.035 * pow(max(dot(dir, uSunDir), 0.0), 5.0) * uHaloCut;
  vec3 col = base;

  // The sun disc and its corona.
  if (dot(uDiscCol, vec3(1.0)) > 0.0001) {
    vec3 S = uSunDir;
    vec3 rt = normalize(cross(S, vec3(0.0, 1.0, 0.0)));
    vec3 upv = cross(rt, S);
    vec2 q = vec2(dot(dir, rt), dot(dir, upv));
    float ahead = dot(dir, S);
    float ang = acos(clamp(ahead, -1.0, 1.0));
    float R = uSunSize;
    float angF = length(vec2(q.x, q.y / (1.0 - uDiscFlat)));
    angF = ahead > 0.0 ? angF : 9.0;
    float disc = 1.0 - smoothstep(R * 0.94, R * 1.04, angF);
    float rr = min(angF / R, 1.0);
    float limb = 0.7 + 0.3 * sqrt(max(1.0 - rr * rr, 0.0));
    vec3 dc = uDiscCol * limb;
    if (uDiscBands > 0.0) {
      // The setting sun: redder limb and lower half, with thin haze bands drifting across it.
      float y = q.y / R;
      float band = smoothstep(0.45, 0.8, vnoise(vec2(y * 4.5 + uTime * 0.05, q.x / R * 0.6 - uTime * 0.03)));
      dc *= 1.0 - uDiscBands * band * smoothstep(0.4, -0.7, y) * 0.75;
      dc *= mix(vec3(1.0), vec3(1.0, 0.6, 0.42), uDiscBands * (rr * rr * 0.7 + smoothstep(0.2, -1.0, y) * 0.4));
    }
    col += dc * disc;
    col += uCorona * exp(-ang / 0.014);
  }

  // Spice vision: a 22° halo rings the sun, red inside, blue outside.
  if (uTrance > 0.001) {
    float sa = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));
    float ringT = (sa - 0.372) / 0.026;
    vec3 ringC = mix(vec3(1.0, 0.45, 0.2), vec3(0.45, 0.6, 1.0), clamp(ringT * 0.5 + 0.5, 0.0, 1.0));
    col += uSunCol * ringC * uTrance * 0.014 * exp(-ringT * ringT * 2.0) * smoothstep(-0.1, 0.05, dir.y);
  }

  // Moons and stars.
  float occ = 0.0;
  if (uMoonPhase.x < 0.0) col = dayMoon(dir, uMoon1, uMoonSize.x, uMoonLight.x, col);
  else if (uMoonLight.x > 0.001) col += phaseMoon(dir, uMoon1, uMoonSize.x, uMoonPhase.x, uMoonLight.x, 1.7, occ);
  if (uMoonPhase.y < 0.0) col = dayMoon(dir, uMoon2, uMoonSize.y, uMoonLight.y, col);
  else if (uMoonLight.y > 0.001) col += phaseMoon(dir, uMoon2, uMoonSize.y, uMoonPhase.y, uMoonLight.y, 8.3, occ);

  float moonGlow = max(uMoonGlow, uTrance * 0.8);
  if (moonGlow > 0.0 && uMoonLight.x > 0.0) {
    float a1 = acos(clamp(dot(dir, uMoon1), -1.0, 1.0));
    float o = max(a1 - uMoonSize.x, 0.0);
    float g = 0.08 * exp(-o / (uMoonSize.x * 0.35)) + 0.022 * exp(-o / (uMoonSize.x * 1.6));
    col += vec3(0.58, 0.68, 0.9) * g * moonGlow * uMoonLight.x * (1.0 - occ);
  }

  // Under spice vision the stars come out even by day.
  float stars = max(uStars, uTrance * 0.9);
  if (stars > 0.001 && dir.y > -0.05) {
    float dark = 1.0 - smoothstep(0.02, 0.32, lum(base)) * (1.0 - uTrance * 0.9);
    float vis = stars * dark * smoothstep(-0.02, 0.16, dir.y) * (1.0 - occ) * (1.0 + uTrance * 3.0 * lum(base));
    if (vis > 0.001) {
      float twk = mix(0.75, 0.2, smoothstep(0.03, 0.55, dir.y));
      vec3 st = starLayer(dir, 150.0, 0.11, 0.075, 1.6, twk);
      st += starLayer(dir, 290.0, 0.16, 0.08, 0.55, twk);
#if STAR_LAYERS >= 3
      st += starLayer(dir, 520.0, 0.2, 0.085, 0.24, twk * 0.6);
#endif
      float milky = max(uMilky, uTrance * 0.7);
      if (milky > 0.001) {
        vec3 mw = milkyWay(dir);
        st += mw * 0.026 * milky;
#if STAR_LAYERS >= 3
        // Extra faint stars crowd the band.
        st += starLayer(dir, 760.0, 0.35 * clamp(dot(mw, vec3(0.6)), 0.0, 1.0), 0.09, 0.2, 0.2) * milky;
#endif
      }
      col += st * vis;
    }
  }

  // A lightning flash inside a storm lights the whole dome a little.
  col += vec3(0.62, 0.72, 1.0) * uFlash.x * (0.35 + 0.65 * smoothstep(-0.1, 0.5, dir.y));

  // A little dust in the air so the gradient never bands.
  col *= 0.985 + 0.03 * hash12(gl_FragCoord.xy + fract(uTime) * 91.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface SkyDomeLook {
  disc: THREE.Color;
  corona: THREE.Color;
  flatten: number;
  bands: number;
  milky: number;
  moonGlow: number;
  haloCut: number;
}

/** The dome. Shares the atmosphere uniforms by reference; the look uniforms are its own. */
export class SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.SphereGeometry;
  private mat: THREE.ShaderMaterial;
  private layers = -1;

  constructor(atmosphere: AtmosphereUniforms, starLayers = 3) {
    this.geo = new THREE.SphereGeometry(4000, 48, 24);
    // The Milky Way's plane: rising from the horizon left of the Contact view and arching high over the moon.
    const p1 = dirFromAngles(78 * DEG, -2 * DEG);
    const p2 = dirFromAngles(8 * DEG, 64 * DEG);
    const galN = new THREE.Vector3().crossVectors(p1, p2).normalize();
    const c0 = dirFromAngles(60 * DEG, 9 * DEG);
    const galC = c0.addScaledVector(galN, -c0.dot(galN)).normalize();
    this.uniforms = {
      ...atmosphere,
      uDiscCol: { value: new THREE.Color(10, 8.6, 6.6) },
      uCorona: { value: new THREE.Color(1.4, 1.15, 0.81) },
      uDiscFlat: { value: 0 },
      uDiscBands: { value: 0 },
      uMilky: { value: 0 },
      uMoonGlow: { value: 0 },
      uHaloCut: { value: 0 },
      uPixAngle: { value: 0.001 },
      uGalN: { value: galN },
      uGalC: { value: galC },
      /** x: flash brightness (HDR) added to the whole dome. */
      uFlash: { value: new THREE.Vector3() },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.setStarLayers(starLayers);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.name = "sky-dome";
  }

  setStarLayers(n: number) {
    const k = n >= 3 ? 3 : 2;
    if (k === this.layers) return;
    this.layers = k;
    this.mat.defines.STAR_LAYERS = k;
    this.mat.needsUpdate = true;
  }

  /** Radians per drawing-buffer pixel at the centre of the view (keeps stars and edges one pixel soft). */
  setPixelAngle(fovDeg: number, bufferHeight: number) {
    this.uniforms.uPixAngle.value = (2 * Math.tan((fovDeg * DEG) / 2)) / Math.max(1, bufferHeight);
  }

  setLook(l: SkyDomeLook) {
    const u = this.uniforms;
    (u.uDiscCol.value as THREE.Color).copy(l.disc);
    (u.uCorona.value as THREE.Color).copy(l.corona);
    u.uDiscFlat.value = l.flatten;
    u.uDiscBands.value = l.bands;
    u.uMilky.value = l.milky;
    u.uMoonGlow.value = l.moonGlow;
    u.uHaloCut.value = l.haloCut;
  }

  setFlash(v: number) {
    (this.uniforms.uFlash.value as THREE.Vector3).x = v;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
