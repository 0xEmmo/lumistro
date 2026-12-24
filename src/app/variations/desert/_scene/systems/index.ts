import type { System } from "../core/types";
import { TiltSystem } from "./tilt";
import { SkySystem } from "./sky";
import { DayNightSystem } from "./daynight";
import { StormSystem } from "./storm";
import { AircraftSystem } from "./aircraft";
import { ScrollPathSystem } from "./scrollPath";
import { RideSystem } from "./ride";
import { SwallowSystem } from "./swallow";
import { CinematicsSystem } from "./cinematics";
import { ColossusSystem } from "./colossus";
import { TerrainSystem } from "./terrain";
import { FootprintsSystem } from "./footprints";
import { HuntSystem } from "./hunt";
import { ThumperSystem } from "./thumper";
import { WormSystem } from "./worm";
import { CurtainSystem } from "./curtain";
import { FinaleSystem } from "./finale";
import { ParticlesSystem } from "./particles";
import { SpiceVisionSystem } from "./spiceVision";
import { EruptionSystem } from "./eruption";
import { SandNameSystem } from "./sandName";
import { ScoreSystem } from "./score";

/**
 * Every system, in update order (init runs in the same order, so a system can read an API provided above it during
 * init; read APIs lazily otherwise). FROZEN after Phase A: lanes fill in their own system files and keep the export
 * names. Owners: [core] frozen, [L1] cinema, [L2] ground, [L3] sky, [L4] spice, [L5] ride, [L6] score.
 */
export function createSystems(): System[] {
  return [
    new TiltSystem(), // [L2] #17: first, so tilt reaches the light and the camera this frame
    new SkySystem(), // [L3] dome + golden-hour light by scroll
    new DayNightSystem(), // [L3] #9: after sky, overrides the light
    new StormSystem(), // [L3] #10
    new AircraftSystem(), // [L3] #11
    new ScrollPathSystem(), // [core] the scroll camera (PRIORITY.scroll)
    new RideSystem(), // [L5] #1, #13
    new SwallowSystem(), // [L1] #2
    new CinematicsSystem(), // [L1] #14
    new ColossusSystem(), // [L1] #5
    new TerrainSystem(), // [core] dune mesh
    new FootprintsSystem(), // [L2] #12
    new HuntSystem(), // [L2] #3
    new ThumperSystem(), // [L1] device, beats, click and "Call the worm"
    new WormSystem(), // [L1] #4 + the attack sequence
    new CurtainSystem(), // [L1] sand sheets off the body
    new FinaleSystem(), // [L1] Contact breach
    new ParticlesSystem(), // [L4] spice motes + gusts
    new SpiceVisionSystem(), // [L4] #6
    new EruptionSystem(), // [L4] #7
    new SandNameSystem(), // [L4] #8
    new ScoreSystem(), // [L6] #15: last, hears everything
  ];
}
