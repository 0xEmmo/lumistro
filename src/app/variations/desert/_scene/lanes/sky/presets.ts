import * as THREE from "three";
import { SUN_AZIMUTH, type Atmosphere } from "../../core/atmosphere";
import { DEG, lerp, smoothstep } from "../../common";
import type { PostChain } from "../../core/post";

/*
 * Day to night (#9): four light presets and their interpolation.
 *
 *   0 golden hour  the original look, exactly (the hero)
 *   1 noon         white-hot: high sun, short shadows, bleached high-key sand, pale sky, heat shimmer
 *   2 dusk         low red sun, long violet shadows, warm spice glow
 *   3 night        cool blue moonlight from the huge low moon, stars, a second moon
 *
 * At night the atmosphere's "sun" is the big moon: it lights the dunes from the moon's direction, so the crests
 * catch silver rims and the finale breach stands in silhouette against the disc. The sky dome hides the sun disc and
 * draws the moon there instead.
 */

export type MoonPreset = { azimuth: number; elevation: number; size: number; phase: number; intensity: number };

export interface SkyPreset {
  sun: { azimuth: number; elevation: number; color: THREE.Color; intensity: number; size: number };
  /** The visible sun disc (HDR colour, 0 hides it), its squash near the horizon, haze bands and tight corona. */
  disc: { color: THREE.Color; flatten: number; bands: number; corona: THREE.Color };
  /** Multiplier on the grade's warm sun glow (1 = original). Applied through the sky lane's glow hook. */
  sunGlow: number;
  sky: { zenith: THREE.Color; horizon: THREE.Color; glow: THREE.Color; belt: THREE.Color };
  fog: { color: THREE.Color; density: number; tint: number };
  ambient: THREE.Color;
  bounce: THREE.Color;
  exposure: number;
  stars: number;
  milky: number;
  moons: [MoonPreset, MoonPreset];
  /** Soft halo around the big moon. */
  moonGlow: number;
  /** How much of the sky's wide sun halo to take back out (night: the moon's halo is tighter than the sun's). */
  haloCut: number;
  sand: { a: THREE.Color; b: THREE.Color; pale: THREE.Color; shadow: THREE.Color };
  grade: { lift: THREE.Vector3; gain: THREE.Vector3; saturation: number; vignette: number; shimmer: number };
  /** Floor for atmosphere.spiceBoost: spice motes glow at dusk. */
  spice: number;
  /** Noon heat: shimmer and mirage pass amount. */
  heat: number;
  /** Storm dust under this light: the lit face and the dark core (linear, unlit albedo-ish). */
  dust: { lit: THREE.Color; dark: THREE.Color };
}

const c = (hex: string) => new THREE.Color(hex);
const rgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The original golden hour for a sun elevation (mirrors Atmosphere.setGoldenHour, plus the original defaults). */
export function goldenHour(elevation: number): SkyPreset {
  const warm = smoothstep(10 * DEG, 0.5 * DEG, elevation);
  return {
    sun: {
      azimuth: SUN_AZIMUTH,
      elevation,
      color: rgb(1, lerp(0.76, 0.5, warm), lerp(0.52, 0.24, warm)),
      intensity: lerp(6.2, 5.2, warm),
      size: 0.03,
    },
    disc: { color: rgb(1.0, 0.86, 0.66).multiplyScalar(10), flatten: 0, bands: 0, corona: rgb(1.0, 0.82, 0.58).multiplyScalar(1.4) },
    sunGlow: 1,
    sky: {
      zenith: c("#5f6f7d").lerp(c("#4a5568"), warm),
      horizon: c("#e8c595").lerp(c("#f2ad72"), warm),
      glow: c("#f6c286").lerp(c("#ff9248"), warm),
      belt: c("#c9a3a0"),
    },
    fog: { color: c("#c9a27a"), density: 0.00112, tint: 0 },
    ambient: rgb(lerp(0.14, 0.11, warm), lerp(0.155, 0.11, warm), lerp(0.2, 0.16, warm)),
    bounce: rgb(lerp(0.32, 0.3, warm), lerp(0.19, 0.14, warm), lerp(0.1, 0.06, warm)),
    exposure: 1,
    stars: 0,
    milky: 0,
    moons: [
      { azimuth: -30.5 * DEG, elevation: 9 * DEG, size: 0.021, phase: -1, intensity: 1 },
      { azimuth: -27.5 * DEG, elevation: 12.5 * DEG, size: 0.012, phase: -1, intensity: 1 },
    ],
    moonGlow: 0,
    haloCut: 0,
    sand: { a: c("#c47b40"), b: c("#d8955a"), pale: c("#ecc796"), shadow: c("#3b3550") },
    grade: { lift: v3(0, 0, 0), gain: v3(1, 1, 1), saturation: 1, vignette: 1, shimmer: 1 },
    spice: 0,
    heat: 0,
    dust: { lit: c("#c48a55"), dark: c("#3d2416") },
  };
}

function noon(): SkyPreset {
  return {
    sun: { azimuth: 16 * DEG, elevation: 63 * DEG, color: rgb(1.0, 0.95, 0.86), intensity: 6.4, size: 0.022 },
    disc: { color: rgb(1.0, 0.98, 0.94).multiplyScalar(40), flatten: 0, bands: 0, corona: rgb(1.0, 0.95, 0.85).multiplyScalar(3) },
    sunGlow: 0.6,
    sky: { zenith: c("#7f9cb6"), horizon: c("#f3e9d8"), glow: c("#fff6e6"), belt: c("#e6dccd") },
    fog: { color: c("#eadcc4"), density: 0.00112, tint: 0.4 },
    ambient: rgb(0.24, 0.26, 0.31),
    bounce: rgb(0.38, 0.29, 0.2),
    exposure: 0.55,
    stars: 0,
    milky: 0,
    moons: [
      { azimuth: -40 * DEG, elevation: 28 * DEG, size: 0.024, phase: 0.62, intensity: 0.2 },
      { azimuth: -33 * DEG, elevation: 33 * DEG, size: 0.012, phase: 0.7, intensity: 0.15 },
    ],
    moonGlow: 0,
    haloCut: 0,
    sand: { a: c("#cf9a66"), b: c("#ddb07f"), pale: c("#efd5ae"), shadow: c("#6c5c70") },
    grade: { lift: v3(0.018, 0.016, 0.012), gain: v3(1.02, 1.0, 0.95), saturation: 0.86, vignette: 0.7, shimmer: 3.2 },
    spice: 0,
    heat: 1,
    dust: { lit: c("#c89a68"), dark: c("#5a3c22") },
  };
}

function dusk(): SkyPreset {
  return {
    sun: { azimuth: SUN_AZIMUTH + 4 * DEG, elevation: 1.5 * DEG, color: rgb(1.0, 0.36, 0.11), intensity: 5.4, size: 0.046 },
    disc: { color: rgb(1.0, 0.42, 0.16).multiplyScalar(7.5), flatten: 0.14, bands: 0.5, corona: rgb(1.0, 0.36, 0.12).multiplyScalar(1.6) },
    sunGlow: 0.85,
    sky: { zenith: c("#1f2a4a"), horizon: c("#e57b45"), glow: c("#ff5a1e"), belt: c("#8c6286") },
    fog: { color: c("#83504c"), density: 0.00118, tint: 0.28 },
    ambient: rgb(0.085, 0.07, 0.16),
    bounce: rgb(0.2, 0.085, 0.045),
    exposure: 1.2,
    stars: 0.35,
    milky: 0,
    moons: [
      { azimuth: 58 * DEG, elevation: 19 * DEG, size: 0.05, phase: 0.36, intensity: 0.45 },
      { azimuth: 47 * DEG, elevation: 27 * DEG, size: 0.016, phase: 0.14, intensity: 0.5 },
    ],
    moonGlow: 0.25,
    haloCut: 0,
    sand: { a: c("#b86a3c"), b: c("#c97f4a"), pale: c("#e3a46e"), shadow: c("#3a2c66") },
    grade: { lift: v3(0.006, 0.0, 0.014), gain: v3(1.04, 0.97, 0.94), saturation: 1.12, vignette: 1.2, shimmer: 0.5 },
    spice: 0.55,
    heat: 0,
    dust: { lit: c("#a8623e"), dark: c("#2c1812") },
  };
}

/** The big moon at night: low, in front of the Contact camera (yaw 38°), where the golden sun sat. */
export const NIGHT_MOON = { azimuth: 33 * DEG, elevation: 8.5 * DEG, size: 0.13 };

function night(): SkyPreset {
  return {
    sun: { azimuth: NIGHT_MOON.azimuth, elevation: NIGHT_MOON.elevation, color: rgb(0.6, 0.74, 1.0), intensity: 1.5, size: NIGHT_MOON.size },
    disc: { color: rgb(0, 0, 0), flatten: 0, bands: 0, corona: rgb(0, 0, 0) },
    sunGlow: 0,
    sky: { zenith: c("#02040a"), horizon: c("#141c2e"), glow: c("#2a3754"), belt: c("#0a0e1a") },
    fog: { color: c("#141c2d"), density: 0.00095, tint: 0.35 },
    ambient: rgb(0.03, 0.04, 0.07),
    bounce: rgb(0.018, 0.02, 0.028),
    exposure: 1.85,
    stars: 1,
    milky: 1,
    moons: [
      { azimuth: NIGHT_MOON.azimuth, elevation: NIGHT_MOON.elevation, size: NIGHT_MOON.size, phase: 0.455, intensity: 0.34 },
      { azimuth: 15 * DEG, elevation: 22 * DEG, size: 0.026, phase: 0.27, intensity: 0.42 },
    ],
    moonGlow: 1,
    haloCut: 0.75,
    sand: { a: c("#a4826a"), b: c("#b4967e"), pale: c("#cbb7a4"), shadow: c("#18203e") },
    grade: { lift: v3(0.0, 0.004, 0.012), gain: v3(0.92, 0.98, 1.1), saturation: 0.8, vignette: 1.35, shimmer: 0 },
    spice: 0.15,
    heat: 0,
    dust: { lit: c("#5a6278"), dark: c("#101219") },
  };
}

/** The four presets, indexed by time of day (0 golden, 1 noon, 2 dusk, 3 night). */
export function createPresets(): readonly [SkyPreset, SkyPreset, SkyPreset, SkyPreset] {
  return [goldenHour(6.5 * DEG), noon(), dusk(), night()];
}

/** A scratch preset to blend into (allocate once). */
export function createScratch(): SkyPreset {
  return goldenHour(6.5 * DEG);
}

const lerpMoon = (o: MoonPreset, a: MoonPreset, b: MoonPreset, t: number) => {
  o.azimuth = lerp(a.azimuth, b.azimuth, t);
  o.elevation = lerp(a.elevation, b.elevation, t);
  o.size = lerp(a.size, b.size, t);
  o.intensity = lerp(a.intensity, b.intensity, t);
  // Lit-by-the-sun (-1) and explicit phases do not mix: take whichever side is brighter right now.
  if (a.phase < 0 || b.phase < 0) o.phase = a.intensity * (1 - t) >= b.intensity * t ? a.phase : b.phase;
  else o.phase = lerp(a.phase, b.phase, t);
};

/** out = mix(a, b, t). No allocations. */
export function blendPresets(a: SkyPreset, b: SkyPreset, t: number, out: SkyPreset) {
  out.sun.azimuth = lerp(a.sun.azimuth, b.sun.azimuth, t);
  out.sun.elevation = lerp(a.sun.elevation, b.sun.elevation, t);
  out.sun.color.lerpColors(a.sun.color, b.sun.color, t);
  out.sun.intensity = lerp(a.sun.intensity, b.sun.intensity, t);
  out.sun.size = lerp(a.sun.size, b.sun.size, t);
  out.disc.color.lerpColors(a.disc.color, b.disc.color, t);
  out.disc.flatten = lerp(a.disc.flatten, b.disc.flatten, t);
  out.disc.bands = lerp(a.disc.bands, b.disc.bands, t);
  out.disc.corona.lerpColors(a.disc.corona, b.disc.corona, t);
  out.sunGlow = lerp(a.sunGlow, b.sunGlow, t);
  out.sky.zenith.lerpColors(a.sky.zenith, b.sky.zenith, t);
  out.sky.horizon.lerpColors(a.sky.horizon, b.sky.horizon, t);
  out.sky.glow.lerpColors(a.sky.glow, b.sky.glow, t);
  out.sky.belt.lerpColors(a.sky.belt, b.sky.belt, t);
  out.fog.color.lerpColors(a.fog.color, b.fog.color, t);
  out.fog.density = lerp(a.fog.density, b.fog.density, t);
  out.fog.tint = lerp(a.fog.tint, b.fog.tint, t);
  out.ambient.lerpColors(a.ambient, b.ambient, t);
  out.bounce.lerpColors(a.bounce, b.bounce, t);
  // Exposure is perceptual: blend it in log space so the swing through dusk to night stays even.
  out.exposure = Math.exp(lerp(Math.log(a.exposure), Math.log(b.exposure), t));
  out.stars = lerp(a.stars, b.stars, t);
  out.milky = lerp(a.milky, b.milky, t);
  lerpMoon(out.moons[0], a.moons[0], b.moons[0], t);
  lerpMoon(out.moons[1], a.moons[1], b.moons[1], t);
  out.moonGlow = lerp(a.moonGlow, b.moonGlow, t);
  out.haloCut = lerp(a.haloCut, b.haloCut, t);
  out.sand.a.lerpColors(a.sand.a, b.sand.a, t);
  out.sand.b.lerpColors(a.sand.b, b.sand.b, t);
  out.sand.pale.lerpColors(a.sand.pale, b.sand.pale, t);
  out.sand.shadow.lerpColors(a.sand.shadow, b.sand.shadow, t);
  out.grade.lift.lerpVectors(a.grade.lift, b.grade.lift, t);
  out.grade.gain.lerpVectors(a.grade.gain, b.grade.gain, t);
  out.grade.saturation = lerp(a.grade.saturation, b.grade.saturation, t);
  out.grade.vignette = lerp(a.grade.vignette, b.grade.vignette, t);
  out.grade.shimmer = lerp(a.grade.shimmer, b.grade.shimmer, t);
  out.spice = lerp(a.spice, b.spice, t);
  out.heat = lerp(a.heat, b.heat, t);
  out.dust.lit.lerpColors(a.dust.lit, b.dust.lit, t);
  out.dust.dark.lerpColors(a.dust.dark, b.dust.dark, t);
  return out;
}

/** The preset for a continuous time of day 0..3. */
export function presetAt(presets: readonly SkyPreset[], tod: number, out: SkyPreset) {
  const x = Math.min(Math.max(tod, 0), presets.length - 1);
  const i = Math.min(Math.floor(x), presets.length - 2);
  return blendPresets(presets[i], presets[i + 1], x - i, out);
}

export type SandColors = { sandA: THREE.Color; sandB: THREE.Color; sandPale: THREE.Color; shadowTint: THREE.Color };

/** Write a preset into the atmosphere (and the sand colours and the grade, when given). */
export function applyPreset(p: SkyPreset, atm: Atmosphere, sand: SandColors | null, post: PostChain | null) {
  const sun = atm.sun;
  sun.azimuth = p.sun.azimuth;
  sun.elevation = p.sun.elevation;
  sun.color.copy(p.sun.color);
  sun.intensity = p.sun.intensity;
  sun.size = p.sun.size;
  atm.sky.zenith.copy(p.sky.zenith);
  atm.sky.horizon.copy(p.sky.horizon);
  atm.sky.glow.copy(p.sky.glow);
  atm.sky.belt.copy(p.sky.belt);
  atm.fog.color.copy(p.fog.color);
  atm.fog.density = p.fog.density;
  atm.fog.tint = p.fog.tint;
  atm.ambient.copy(p.ambient);
  atm.bounce.copy(p.bounce);
  atm.exposure = p.exposure;
  atm.stars = p.stars;
  for (let i = 0; i < 2; i++) {
    const m = atm.moons[i];
    const q = p.moons[i];
    m.azimuth = q.azimuth;
    m.elevation = q.elevation;
    m.size = q.size;
    m.phase = q.phase;
    m.intensity = q.intensity;
  }
  if (sand) {
    sand.sandA.copy(p.sand.a);
    sand.sandB.copy(p.sand.b);
    sand.sandPale.copy(p.sand.pale);
    sand.shadowTint.copy(p.sand.shadow);
  }
  if (post) {
    const g = post.grade;
    g.lift.copy(p.grade.lift);
    g.gain.copy(p.grade.gain);
    g.saturation = p.grade.saturation;
    g.vignette = p.grade.vignette;
    g.shimmer = p.grade.shimmer;
  }
}
