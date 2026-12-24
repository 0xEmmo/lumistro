import { smoothstep } from "../../common";
import type { Ctx, Frame, ScrollState, SectionName, System } from "../../core/types";
import type { TerrainApi } from "../../systems/terrain";
import { applyPreset, createPresets, createScratch, presetAt } from "./presets";
import type { SkyApi } from "./skySystem";

/*
 * Day to night (#9). The time of day follows the scroll zones:
 *
 *   hero 0 golden · swallow → 1 noon (while the screen is dark inside the worm) · experience 1
 *   stormA → 2 dusk (inside the storm) · work 2 · stormB → 3 night (inside the storm) · contact 3
 *
 * Each frame the blended preset is written into the atmosphere (light, sky, fog, exposure, moons, stars), the sand
 * colours and the grade, and handed to the sky system for the dome and the heat pass. Systems that modulate the
 * light (the storm's darkness and flashes) run after this one.
 */

/** Which progress of a zone drives its transition, and where inside it the light changes. */
export type ZoneMeasure = "pinned" | "progress" | "through";
export type TodWindow = { measure: ZoneMeasure; from: number; to: number };

export const TOD_WINDOWS: Record<"swallow" | "stormA" | "stormB", TodWindow> = {
  // The swallow goes dark between pinned 0.55 and 0.8 (L1): change the light in the dark.
  swallow: { measure: "pinned", from: 0.6, to: 0.8 },
  // The storm's dark core (the camera deep in the dust, the view gone) is through 0.455-0.525 (storm.ts).
  stormA: { measure: "through", from: 0.455, to: 0.525 },
  stormB: { measure: "through", from: 0.455, to: 0.525 },
};

const NEXT: Record<"swallow" | "stormA" | "stormB", SectionName> = { swallow: "experience", stormA: "work", stormB: "contact" };

/** Time of day from the scroll zones. A missing zone falls back to reaching the next content zone. */
export function timeOfDayAt(s: ScrollState, windows = TOD_WINDOWS): number {
  let tod = 0;
  for (const name of ["swallow", "stormA", "stormB"] as const) {
    const z = s.sections[name];
    const w = windows[name];
    if (z.el && z.height > 0) tod += smoothstep(w.from, w.to, z[w.measure]);
    else {
      const next = s.sections[NEXT[name]];
      if (next.el && next.height > 0) tod += smoothstep(next.top - s.vh * 0.7, next.top - s.vh * 0.25, s.y);
    }
  }
  return tod;
}

export class DayNightSystem implements System {
  readonly name = "daynight";
  windows = TOD_WINDOWS;
  private ctx!: Ctx;
  private presets = createPresets();
  private scratch = createScratch();
  private lastTod = -1;
  private scrollRaf = 0;
  private staleTries = 0;

  init(ctx: Ctx) {
    this.ctx = ctx;
    // Reduced motion has no loop: ask for a still frame when scrolling moves the light or a storm.
    if (ctx.reduced) window.addEventListener("scroll", this.onScroll, { passive: true });
  }

  private onScroll = () => {
    if (!this.scrollRaf) this.scrollRaf = requestAnimationFrame(this.checkScroll);
  };

  private checkScroll = () => {
    this.scrollRaf = 0;
    const ctx = this.ctx;
    const s = ctx.scroll;
    // The orchestrator refreshes the scroll model in its own scroll rAF, which can run after this one: until it
    // has caught up with the page, look again next frame (and render anyway if it never does).
    if (Math.abs(s.y - window.scrollY) > 0.5 && this.staleTries < 3) {
      this.staleTries++;
      this.scrollRaf = requestAnimationFrame(this.checkScroll);
      return;
    }
    const stale = this.staleTries >= 3;
    this.staleTries = 0;
    const tod = timeOfDayAt(s, this.windows);
    const inStorm = (z: number) => z > 0.1 && z < 0.9;
    if (stale || Math.abs(tod - this.lastTod) > 0.004 || inStorm(s.sections.stormA.through) || inStorm(s.sections.stormB.through) || ctx.bus.storm.value > 0) {
      ctx.requestFrame();
    }
  };

  update(f: Frame) {
    const ctx = this.ctx;
    const atm = ctx.atmosphere;
    const sky: SkyApi | undefined = ctx.api.get("sky");
    const tod = sky?.override ?? timeOfDayAt(f.scroll, this.windows);
    const p = presetAt(this.presets, tod, this.scratch);
    const terrain: TerrainApi | undefined = ctx.api.get("terrain");
    applyPreset(p, atm, terrain ? terrain.colors : null, ctx.post);
    atm.timeOfDay = tod;
    this.lastTod = tod;
    if (p.spice > atm.spiceBoost) atm.spiceBoost = p.spice;
    sky?.setPreset(p, tod, f.index);
  }

  dispose() {
    window.removeEventListener("scroll", this.onScroll);
    cancelAnimationFrame(this.scrollRaf);
    this.scrollRaf = 0;
  }
}
