import type * as THREE from "three";
import type { AtmosphereUniforms } from "./core/atmosphere";
import { SkyDome } from "./lanes/sky/skyDome";

/*
 * The sky dome (L3). The dome itself lives in lanes/sky/skyDome.ts (sun disc, moons with phases, stars, Milky Way);
 * this module keeps the original createSky() handle for anything that wants a bare dome. With the atmosphere's
 * golden-hour defaults it draws the original sky.
 */

export type Sky = { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform>; dispose: () => void };

export function createSky(atmosphere: AtmosphereUniforms): Sky {
  const dome = new SkyDome(atmosphere);
  return { mesh: dome.mesh, uniforms: dome.uniforms, dispose: () => dome.dispose() };
}
