import * as THREE from "three";
import { bus } from "../bus";
import { lerp, SKY_GLSL, smoothstep } from "../common";

const DEG = Math.PI / 180;

/** The sun's bearing in the original golden hour, in camera-yaw convention (the yaw at which the camera faces it). */
export const SUN_AZIMUTH = 31 * DEG;

/** Direction for an azimuth (camera-yaw convention: 0 is -Z, positive turns toward -X) and an elevation. */
export function dirFromAngles(azimuth: number, elevation: number, out = new THREE.Vector3()) {
  const c = Math.cos(elevation);
  return out.set(-Math.sin(azimuth) * c, Math.sin(elevation), -Math.cos(azimuth) * c).normalize();
}

/** The dune field's three wind directions. They shape the dunes: never animate them. */
const W1 = new THREE.Vector2(0.94, 0.34).normalize();
const W2 = W1.clone().rotateAround(new THREE.Vector2(), 30 * DEG);
const W3 = W1.clone().rotateAround(new THREE.Vector2(), -52 * DEG);

/** Uniforms every scene material shares by reference. Spread them first: `uniforms: { ...atmosphere.uniforms, ...own }`. */
export function createAtmosphereUniforms() {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 0.15, -1).normalize() },
    uSunH: { value: new THREE.Vector2(0, -1) },
    uSunTan: { value: 0.15 },
    uSunCol: { value: new THREE.Color(5, 3.6, 2.3) },
    uSunSize: { value: 0.03 },
    uSkyAmb: { value: new THREE.Color(0.2, 0.22, 0.26) },
    uBounce: { value: new THREE.Color(0.3, 0.18, 0.1) },
    uHorizon: { value: new THREE.Color("#e8cfa6") },
    uZenith: { value: new THREE.Color("#6f7f8a") },
    uGlow: { value: new THREE.Color("#f7c48a") },
    uBelt: { value: new THREE.Color("#c9a3a0") },
    uFogDensity: { value: 0.00112 },
    uFogColor: { value: new THREE.Color("#c9a27a") },
    uFogTint: { value: 0 },
    uStars: { value: 0 },
    uMoon1: { value: dirFromAngles(-30.5 * DEG, 9 * DEG) },
    uMoon2: { value: dirFromAngles(-27.5 * DEG, 12.5 * DEG) },
    /** Angular radii in radians. */
    uMoonSize: { value: new THREE.Vector2(0.021, 0.012) },
    /** Per moon: -1 lit from the real sun (original look), else 0..1 phase (0 new, 0.5 full, 1 new again). */
    uMoonPhase: { value: new THREE.Vector2(-1, -1) },
    uMoonLight: { value: new THREE.Vector2(1, 1) },
    uTimeOfDay: { value: 0 },
    uTrance: { value: 0 },
    uWind1: { value: W1.clone() },
    uWind2: { value: W2.clone() },
    uWind3: { value: W3.clone() },
    /** Wind carrying particles, world units per second. */
    uWindVel: { value: new THREE.Vector3(6, 0, 2) },
    uSpiceBoost: { value: 0 },
  };
}
export type AtmosphereUniforms = ReturnType<typeof createAtmosphereUniforms>;

export type Moon = { azimuth: number; elevation: number; size: number; phase: number; intensity: number };

const Z_COOL = new THREE.Color("#5f6f7d");
const Z_WARM = new THREE.Color("#4a5568");
const H_COOL = new THREE.Color("#e8c595");
const H_WARM = new THREE.Color("#f2ad72");
const G_COOL = new THREE.Color("#f6c286");
const G_WARM = new THREE.Color("#ff9248");

/**
 * Light, sky and air, shared by every material. Systems set properties during update; the orchestrator calls
 * commit() once per frame (after all systems, before render) to compose the uniforms, apply the offsets, sync the
 * three.js lights and mirror timeOfDay and trance onto the bus.
 *
 * Set these as properties (commit composes them): sun.*, fog.density, exposure, stars, timeOfDay, trance,
 * spiceBoost, moons[i].*, offsets.*. Colours are THREE.Color objects shared with the uniforms: mutate them in place.
 */
export class Atmosphere {
  readonly uniforms: AtmosphereUniforms = createAtmosphereUniforms();
  /** The GLSL every scene material includes (uniform declarations, skyColor, hazeColor, fogFactor, skyFog, hazeFog). */
  readonly glsl = SKY_GLSL;
  readonly sun = { azimuth: SUN_AZIMUTH, elevation: 6.5 * DEG, color: new THREE.Color(1, 0.76, 0.52), intensity: 6.2, size: 0.03 };
  readonly sky: { zenith: THREE.Color; horizon: THREE.Color; glow: THREE.Color; belt: THREE.Color };
  readonly fog: { color: THREE.Color; density: number; tint: number };
  /** Sky fill (uSkyAmb) and warm ground bounce (uBounce). */
  readonly ambient: THREE.Color;
  readonly bounce: THREE.Color;
  /** Exposure applied in the grade before tone mapping. */
  exposure = 1;
  stars = 0;
  /** 0 golden hour, 1 noon, 2 dusk, 3 night. Informational for materials and the DOM; the day-night system sets the light. */
  timeOfDay = 0;
  /** Spice vision amount 0..1 (written by the spice vision system). */
  trance = 0;
  /** Spice motes flare after a breach, 0..1; the particle system decays it. */
  spiceBoost = 0;
  readonly moons: [Moon, Moon] = [
    { azimuth: -30.5 * DEG, elevation: 9 * DEG, size: 0.021, phase: -1, intensity: 1 },
    { azimuth: -27.5 * DEG, elevation: 12.5 * DEG, size: 0.012, phase: -1, intensity: 1 },
  ];
  /** Added on top of whoever sets the sun and fog, e.g. device tilt: radians, and a fog multiplier offset. */
  readonly offsets = { sunAzimuth: 0, sunElevation: 0, haze: 0 };
  /** Lights for built-in three.js materials (patched with patch()); ShaderMaterials ignore them. */
  readonly sunLight = new THREE.DirectionalLight(0xffffff, Math.PI);
  readonly skyLight = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI);
  private lastTod = -1;

  constructor() {
    const u = this.uniforms;
    this.sky = { zenith: u.uZenith.value, horizon: u.uHorizon.value, glow: u.uGlow.value, belt: u.uBelt.value };
    this.fog = { color: u.uFogColor.value, density: u.uFogDensity.value, tint: 0 };
    this.ambient = u.uSkyAmb.value;
    this.bounce = u.uBounce.value;
    this.sunLight.name = "atmosphere-sun";
    this.skyLight.name = "atmosphere-sky";
    this.setGoldenHour(6.5 * DEG);
    this.commit();
  }

  /** Sun direction in world space after offsets (valid after commit). */
  get sunDir(): THREE.Vector3 {
    return this.uniforms.uSunDir.value;
  }

  /**
   * The original golden-hour light for a sun elevation (radians): bearing, colour, sky and ambient warm up as the
   * sun drops. The hero is 6.5°, experience 8°, work 6.5° and contact 1.9°.
   */
  setGoldenHour(elevation: number) {
    const sun = this.sun;
    sun.azimuth = SUN_AZIMUTH;
    sun.elevation = elevation;
    const warm = smoothstep(10 * DEG, 0.5 * DEG, elevation);
    sun.intensity = lerp(6.2, 5.2, warm);
    sun.color.setRGB(1, lerp(0.76, 0.5, warm), lerp(0.52, 0.24, warm));
    this.sky.zenith.copy(Z_COOL).lerp(Z_WARM, warm);
    this.sky.horizon.copy(H_COOL).lerp(H_WARM, warm);
    this.sky.glow.copy(G_COOL).lerp(G_WARM, warm);
    this.ambient.setRGB(lerp(0.14, 0.11, warm), lerp(0.155, 0.11, warm), lerp(0.2, 0.16, warm));
    this.bounce.setRGB(lerp(0.32, 0.3, warm), lerp(0.19, 0.14, warm), lerp(0.1, 0.06, warm));
  }

  /** Compose the uniforms from the properties. Called by the orchestrator once per frame. */
  commit() {
    const u = this.uniforms;
    const sun = this.sun;
    const az = sun.azimuth + this.offsets.sunAzimuth;
    const el = sun.elevation + this.offsets.sunElevation;
    const S = dirFromAngles(az, el, u.uSunDir.value);
    u.uSunH.value.set(S.x, S.z).normalize();
    u.uSunTan.value = Math.tan(el);
    u.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
    u.uSunSize.value = sun.size;
    u.uFogDensity.value = this.fog.density * Math.max(0, 1 + this.offsets.haze);
    u.uFogTint.value = this.fog.tint;
    u.uStars.value = this.stars;
    u.uTimeOfDay.value = this.timeOfDay;
    u.uTrance.value = this.trance;
    u.uSpiceBoost.value = this.spiceBoost;
    const [m1, m2] = this.moons;
    dirFromAngles(m1.azimuth, m1.elevation, u.uMoon1.value);
    dirFromAngles(m2.azimuth, m2.elevation, u.uMoon2.value);
    u.uMoonSize.value.set(m1.size, m2.size);
    u.uMoonPhase.value.set(m1.phase, m2.phase);
    u.uMoonLight.value.set(m1.intensity, m2.intensity);

    this.sunLight.position.copy(S).multiplyScalar(1000);
    this.sunLight.color.copy(u.uSunCol.value);
    this.skyLight.color.copy(this.ambient);
    this.skyLight.groundColor.copy(this.bounce);

    const tod = Math.round(this.timeOfDay * 100) / 100;
    if (tod !== this.lastTod) {
      this.lastTod = tod;
      bus.timeOfDay.set(tod);
    }
    bus.trance.set(Math.round(this.trance * 1000) / 1000);
  }

  /**
   * Give a built-in three.js material (MeshStandardMaterial, MeshBasicMaterial, …) the scene's fog. It keeps its own
   * lighting from sunLight and skyLight (add them to the scene: the orchestrator does). Call once, before first use.
   */
  patch(material: THREE.Material) {
    const uniforms = this.uniforms;
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prev.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vAtmosWorld;")
        .replace(
          "#include <fog_vertex>",
          `#include <fog_vertex>
          {
            vec4 aw = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              aw = instanceMatrix * aw;
            #endif
            vAtmosWorld = (modelMatrix * aw).xyz;
          }`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vAtmosWorld;\n${SKY_GLSL}`)
        .replace(
          "#include <fog_fragment>",
          `#include <fog_fragment>
          {
            vec3 toCamA = cameraPosition - vAtmosWorld;
            float distA = length(toCamA);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, skyFog(-toCamA / max(distA, 1e-4)), fogFactor(distA));
          }`,
        );
    };
    const prevKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `atmos|${prevKey()}`;
    material.needsUpdate = true;
  }
}
