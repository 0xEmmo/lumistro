import { TerrainMesh } from "../terrain";
import type { Ctx, QualityBudget, System } from "../core/types";

/* The dune surface (core, frozen). Lanes change the sand through ctx.ground (stamps, glow decals) and the light
   through ctx.atmosphere; this system only owns the mesh. */

export interface TerrainApi {
  /** Sand albedo colours and shadow tint (linear THREE.Color, mutate in place; e.g. bleached noon sand). */
  readonly colors: TerrainMesh["colors"];
  /**
   * Move the grid's dense centre near world (x, z), e.g. to follow a far-travelling camera. Snapped to 64 units so
   * the sparse far grid does not swim. Today's grid is centred at (-10, -150), 2700 units in every direction.
   */
  setCenter(x: number, z: number): void;
}

declare module "../core/types" {
  interface SystemApis {
    terrain: TerrainApi;
  }
}

export class TerrainSystem implements System {
  readonly name = "terrain";
  private mesh: TerrainMesh | null = null;
  private ctx!: Ctx;

  init(ctx: Ctx) {
    this.ctx = ctx;
    const mesh = new TerrainMesh(ctx.atmosphere, ctx.ground, ctx.quality.budget);
    this.mesh = mesh;
    ctx.scene.add(mesh.mesh);
    ctx.api.provide("terrain", {
      colors: mesh.colors,
      setCenter: (x, z) => mesh.setCenter(x, z),
    });
  }

  update() {}

  setQuality(q: QualityBudget) {
    this.mesh?.setQuality(q);
  }

  dispose() {
    if (!this.mesh) return;
    this.ctx.scene.remove(this.mesh.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }
}
