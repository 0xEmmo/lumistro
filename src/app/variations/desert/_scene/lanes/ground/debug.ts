import type { Ctx, Tier } from "../../core/types";

/*
 * ?debug=ground: a window handle for tests and tuning (contract section 11 allows lane debug params). The page never
 * reads it. Logs every scene event with its time and exposes the L2 APIs and a tier switch.
 */

interface GroundDebug {
  hunt(): unknown;
  tilt(): unknown;
  footprints(): unknown;
  events(): string[];
  startHunt(): boolean;
  setTier(t: Tier): void;
  tier(): Tier;
}

declare global {
  interface Window {
    __desertGround?: GroundDebug;
  }
}

export function groundDebugOn() {
  try {
    return new URLSearchParams(window.location.search).getAll("debug").includes("ground");
  } catch {
    return false;
  }
}

/** Attach the handle; returns the detach function. */
export function attachGroundDebug(ctx: Ctx, hunt: () => unknown, startHunt: () => boolean): () => void {
  const log: string[] = [];
  const t0 = performance.now();
  const off = ctx.events.onAny((type, p) => {
    log.push(`${((performance.now() - t0) / 1000).toFixed(2)} ${String(type)} ${p === undefined ? "" : JSON.stringify(p)}`);
    if (log.length > 80) log.shift();
  });
  const handle: GroundDebug = {
    hunt,
    tilt: () => {
      const t = ctx.api.get("tilt");
      return t ? { status: t.status, source: t.source, x: t.value.x, y: t.value.y } : null;
    },
    footprints: () => {
      const f = ctx.api.get("footprints");
      return f ? { digging: f.digging, lastStep: f.lastStep } : null;
    },
    events: () => log.slice(),
    startHunt,
    setTier: (t) => ctx.quality.set(t, "override"),
    tier: () => ctx.quality.tier,
  };
  window.__desertGround = handle;
  return () => {
    off();
    if (window.__desertGround === handle) delete window.__desertGround;
  };
}
