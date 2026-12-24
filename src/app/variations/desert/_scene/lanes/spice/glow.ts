import type { GroundService } from "../../core/ground";

/*
 * ground.glowIntensity is one shared switch for the glow field. Each glow user claims it by id every frame it needs
 * light; the field is raised to 1 while anyone holds a claim (decal intensities carry the actual brightness) and
 * dropped back to 0 by the last one out, so the field stops rendering when nothing glows.
 */

const claims = new WeakMap<GroundService, Set<string>>();

export function claimGlow(ground: GroundService, id: string, on: boolean) {
  let s = claims.get(ground);
  if (!s) {
    s = new Set();
    claims.set(ground, s);
  }
  const had = s.size > 0;
  if (on) s.add(id);
  else s.delete(id);
  if (s.size > 0) ground.glowIntensity = Math.max(ground.glowIntensity, 1);
  else if (had) ground.glowIntensity = 0;
}
