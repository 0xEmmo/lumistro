import * as THREE from "three";
import type { Ctx, Tier } from "../../core/types";

/**
 * `?debug=spice`: a small console handle on the real page (window.__spice) for checking this lane's features without
 * playing the whole sequence: hunt catches, geysers, tiers and a state readout. Not installed otherwise.
 */
export function installSpiceDebug(ctx: Ctx, state: () => Record<string, unknown>): () => void {
  let on = false;
  try {
    on = new URLSearchParams(window.location.search).getAll("debug").includes("spice");
  } catch {
    on = false;
  }
  if (!on) return () => {};
  const p = new THREE.Vector3();
  const log: string[] = [];
  const offAny = ctx.events.onAny((type) => {
    log.push(`${(performance.now() / 1000).toFixed(1)} ${String(type)}`);
    if (log.length > 30) log.shift();
  });
  const pick = (sx?: number, sy?: number) => {
    const r = ctx.canvas.getBoundingClientRect();
    const x = r.left + (sx ?? r.width * 0.5);
    const y = r.top + (sy ?? r.height * 0.62);
    if (ctx.input.pick(x, y, p)) return p;
    const f = ctx.camera.forward(new THREE.Vector3()).setY(0).normalize();
    return p.copy(ctx.camera.camera.position).addScaledVector(f, 320);
  };
  const handle = {
    huntCaught: (sx?: number, sy?: number) => {
      const q = pick(sx, sy);
      ctx.events.emit("huntCaught", { x: q.x, z: q.z });
      return { x: q.x, z: q.z };
    },
    erupt: (sx?: number, sy?: number) => {
      const q = pick(sx, sy);
      return ctx.api.get("eruption")?.eruptAt(q.x, q.z, { source: "other" }) ?? false;
    },
    stop: () => ctx.api.get("eruption")?.stop(),
    tier: (t: Tier) => ctx.quality.set(t, "override"),
    state,
    events: () => log.slice(),
  };
  (window as unknown as { __spice?: typeof handle }).__spice = handle;
  return () => {
    offAny();
    delete (window as unknown as { __spice?: unknown }).__spice;
  };
}
