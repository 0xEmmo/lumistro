import * as THREE from "three";
import { DEG } from "../../common";
import { dirFromAngles } from "../../core/atmosphere";
import type { PostPass } from "../../core/post";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import type { TerrainApi } from "../../systems/terrain";
import { HeatPass } from "./heat";
import { applyPreset, goldenHour, type SkyPreset } from "./presets";
import { SkyDome } from "./skyDome";
import { perfOff, type PerfPart } from "./perf";

/*
 * The sky (L3): the dome, the noon heat pass and the hook that scales the grade's sun glow. It provides the "sky"
 * API. The day-night system (next in the update order) blends the light presets and hands this system the result;
 * if day-night is missing, the sky keeps the original golden hour.
 */

export interface SkyApi {
  /** Continuous time of day: 0 golden hour, 1 noon, 2 dusk, 3 night. */
  readonly timeOfDay: number;
  /** The blended light preset this frame (read only). */
  readonly preset: SkyPreset;
  /** World direction of the big moon (atmosphere.moons[0]); valid after the day-night update. */
  readonly bigMoon: THREE.Vector3;
  /** A forced time of day (debug, lab), or null to follow the scroll. */
  readonly override: number | null;
  setOverride(tod: number | null): void;
  /** Scale the grade's warm sun glow under an owner id (1 removes it), e.g. dust in front of the sun. */
  setSunGlow(id: string, scale: number): void;
  /** Light the sky dome with a flash under an owner id (HDR, 0 removes it). */
  setFlash(id: string, hdr: number): void;
  /** Day-night hands over the blended preset once per frame. */
  setPreset(p: SkyPreset, timeOfDay: number, frame: number): void;
}

declare module "../../core/types" {
  interface SystemApis {
    sky: SkyApi;
  }
}

export class SkySystem implements System, SkyApi {
  readonly name = "sky";
  timeOfDay = 0;
  override: number | null = null;
  readonly bigMoon = new THREE.Vector3();
  private ctx!: Ctx;
  private golden = goldenHour(6.5 * DEG);
  private current: SkyPreset = this.golden;
  private presetFrame = -10;
  private dome: SkyDome | null = null;
  private heat: HeatPass | null = null;
  private glowScales = new Map<string, number>();
  private flashes = new Map<string, number>();
  private glowScale = 1;
  private glowPass: PostPass | null = null;
  private removeGlow: (() => void) | null = null;
  private bufferH = 1;
  private debugInstalled = false;

  get preset(): SkyPreset {
    return this.current;
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.dome = new SkyDome(ctx.atmosphere.uniforms, ctx.quality.budget.level >= 2 ? 3 : 2);
    ctx.scene.add(this.dome.mesh);
    this.heat = new HeatPass(ctx.post);
    this.heat.warm(ctx.renderer);

    // The grade's sun glow is warm and fixed: scale it per preset (none at night, less at noon) and under dust.
    // This 'scene' pass draws nothing: it runs after post.update and before the grade reads the uniform.
    const post = ctx.post;
    const glow: PostPass = {
      id: "sky-sunglow",
      slot: "scene",
      order: 1000,
      enabled: false,
      render: () => {
        (post.uniforms.uSunScreen.value as THREE.Vector3).z *= this.glowScale;
      },
    };
    this.glowPass = glow;
    this.removeGlow = post.add(glow);
    ctx.api.provide("sky", this);
    this.installDebug();
  }

  /** `?debug=sky`: window.__sky to force the time of day, scrub a storm, strike a bolt and fly the craft. */
  private installDebug() {
    let on = false;
    try {
      on = new URLSearchParams(window.location.search).getAll("debug").some((v) => v.split(",").includes("sky"));
    } catch {
      on = false;
    }
    if (!on) return;
    const ctx = this.ctx;
    const hooks = {
      tod: (v: number | null) => this.setOverride(v),
      storm: (which: "A" | "B", p: number | null) => ctx.api.get("storm")?.setOverride(which, p),
      strike: () => ctx.api.get("storm")?.strike(),
      fly: () => ctx.api.get("aircraft")?.trigger() ?? false,
      tier: (t: "low" | "medium" | "high" | "ultra") => ctx.quality.set(t),
      off: (parts: PerfPart[]) => {
        perfOff.clear();
        for (const p of parts) perfOff.add(p);
      },
      state: () => {
        const st = ctx.api.get("storm");
        const ac = ctx.api.get("aircraft");
        return {
          timeOfDay: this.timeOfDay,
          storm: st ? { which: st.which, progress: st.progress, intensity: st.intensity, inside: st.inside } : null,
          aircraft: ac ? { flying: ac.flying, position: ac.position.toArray() } : null,
          tier: ctx.quality.tier,
        };
      },
    };
    (window as unknown as { __sky?: typeof hooks }).__sky = hooks;
    this.debugInstalled = true;
  }

  setOverride(tod: number | null) {
    this.override = tod;
    this.ctx?.requestFrame();
  }

  setSunGlow(id: string, scale: number) {
    if (scale >= 0.9999) this.glowScales.delete(id);
    else this.glowScales.set(id, Math.max(0, scale));
  }

  setFlash(id: string, hdr: number) {
    if (hdr > 0) this.flashes.set(id, hdr);
    else this.flashes.delete(id);
  }

  setPreset(p: SkyPreset, timeOfDay: number, frame: number) {
    this.current = p;
    this.timeOfDay = timeOfDay;
    this.presetFrame = frame;
  }

  /** Without a day-night system the original golden hour holds. */
  update(f: Frame) {
    if (f.index - this.presetFrame <= 1) return;
    const ctx = this.ctx;
    const terrain: TerrainApi | undefined = ctx.api.get("terrain");
    applyPreset(this.golden, ctx.atmosphere, terrain ? terrain.colors : null, ctx.post);
    this.current = this.golden;
    this.timeOfDay = 0;
    ctx.atmosphere.timeOfDay = 0;
  }

  /** After every update: the dome follows the camera and takes this frame's look. */
  lateUpdate(f: Frame) {
    const dome = this.dome;
    if (!dome) return;
    const p = this.current;
    const atm = this.ctx.atmosphere;
    const cam = this.ctx.camera.camera;
    dome.mesh.position.copy(cam.position);
    dome.mesh.visible = !perfOff.has("dome");
    dome.setPixelAngle(cam.fov, this.bufferH);
    dome.setLook({ disc: p.disc.color, corona: p.disc.corona, flatten: p.disc.flatten, bands: p.disc.bands, milky: p.milky, moonGlow: p.moonGlow, haloCut: p.haloCut });
    let flash = 0;
    for (const v of this.flashes.values()) flash = Math.max(flash, v);
    dome.setFlash(flash);
    dirFromAngles(atm.moons[0].azimuth, atm.moons[0].elevation, this.bigMoon);
    this.heat?.set(f.reduced || perfOff.has("heat") ? 0 : p.heat);
    let g = p.sunGlow;
    for (const v of this.glowScales.values()) g *= v;
    this.glowScale = g;
    if (this.glowPass) this.glowPass.enabled = g < 0.999;
  }

  resize(_w: number, h: number) {
    this.bufferH = h;
  }

  setQuality(q: QualityBudget) {
    this.dome?.setStarLayers(q.level >= 2 ? 3 : 2);
  }

  dispose() {
    if (this.debugInstalled) delete (window as unknown as { __sky?: unknown }).__sky;
    this.debugInstalled = false;
    this.removeGlow?.();
    this.removeGlow = null;
    this.glowPass = null;
    this.heat?.dispose();
    this.heat = null;
    if (this.dome) {
      this.ctx.scene.remove(this.dome.mesh);
      this.dome.dispose();
      this.dome = null;
    }
  }
}
