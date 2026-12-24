import * as THREE from "three";
import { duneHeight } from "../../common";

/*
 * The ride route (#1, #13): one long, deterministic path across the dunes, shared by the scene (worm, camera,
 * monoliths) and the DOM (the sand-table map, scroll targets). It holds plain arrays only, so the map stays cheap.
 *
 * The path swings through a slow 180° turn: it leaves with the low sun behind the rider (the first monoliths are lit
 * full-face), brings the sun round to the side, and ends heading into it, where the last stones stand in a ring
 * around the spice eruption. Gentle meanders on top bank the camera between stops.
 *
 * Scroll progress maps to distance with a dwell at every stop: the ride surges between monoliths and glides past
 * each one while its panel is on screen.
 */

const DEG = Math.PI / 180;
const W1 = new THREE.Vector2(0.94, 0.34).normalize();
const W2 = W1.clone().rotateAround(new THREE.Vector2(), 30 * DEG);
const W3 = W1.clone().rotateAround(new THREE.Vector2(), -52 * DEG);

/** The static dune surface (the same function as ctx.ground.height), usable without a scene. */
export const duneAt = (x: number, z: number) => duneHeight(x, z, W1, W2, W3);

/** Route constants. Distances are world units. */
export const ROUTE = {
  startX: -2020,
  startZ: 80,
  /** Heading at the start and the end, camera-yaw convention (0 looks down -Z, positive turns left). */
  headingStart: -149 * DEG,
  headingEnd: 31 * DEG,
  /** Meander amplitude (radians) and the sample spacing. */
  meander: 9 * DEG,
  ds: 2,
  /** From the start to the first dwell point. */
  leadIn: 380,
  /** Between monoliths. */
  spacing: 430,
  /** The rider dwells this far before a monolith's closest approach, so the stone is framed ahead. */
  dwellAhead: 175,
  /** Monolith offset from the path (either side). */
  lateral: 100,
  /** From the last featured monolith to the end of the ride, and on to the centre of the ring of stones. */
  toEnd: 560,
  ringAhead: 175,
  ringRadius: 78,
  /** The path runs on past the end so everything ahead can be sampled. */
  overrun: 420,
} as const;

/** Scroll progress of the stops: the lead-in, nine monoliths, the ring, then the eruption at rest. */
export const PROGRESS = {
  first: 0.06,
  step: 0.083,
  ring: 0.86,
  /** The ride comes to rest here; the spice eruption owns the rest of the zone. */
  rest: 0.92,
} as const;

export type StopKind = "monolith" | "ring";

export interface RouteStop {
  /** Stop number along the ride (0 = first monolith). */
  readonly k: number;
  readonly kind: StopKind;
  /** Index into the project list (featured first), or the first non-featured index for the ring. */
  readonly project: number;
  /** Route distance where the camera dwells, and the scroll progress there. */
  readonly dwell: number;
  readonly progress: number;
  /** Route distance of the closest approach (monoliths) or of the ring centre's foot on the path. */
  readonly s: number;
  /** World position of the stone (monolith) or the ring centre, on the static dunes. */
  readonly x: number;
  readonly z: number;
  /** -1 left of the path, +1 right, 0 on it. */
  readonly side: number;
  /** Rotation about +Y that turns the stone's front (+Z) toward the rider at the dwell point. */
  readonly yaw: number;
}

export interface RingStone {
  readonly project: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

export interface RideRoute {
  readonly key: string;
  readonly length: number;
  readonly count: number;
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  /** Unit tangents. */
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  /** Static dune height under the path, and the smoothed surface the worm swims along. */
  readonly ground: Float32Array;
  readonly swim: Float32Array;
  /** Signed curvature (radians per unit, positive turns left). */
  readonly curve: Float32Array;
  readonly stops: readonly RouteStop[];
  readonly ring: readonly RingStone[];
  /** Where the ride comes to rest, and the centre of the ring (the spice eruption's spot). */
  readonly end: number;
  readonly ringX: number;
  readonly ringZ: number;
  readonly featured: number;
}

export interface RoutePoint {
  x: number;
  z: number;
  /** Unit tangent. */
  tx: number;
  tz: number;
  ground: number;
  swim: number;
  curve: number;
}

export const makePoint = (): RoutePoint => ({ x: 0, z: 0, tx: 0, tz: -1, ground: 0, swim: 0, curve: 0 });

const smoothstep01 = (t: number) => {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** Heading as a function of distance: a slow turn plus meanders that alternate with the stops. */
function headingAt(s: number, firstS: number, turnFrom: number, turnTo: number) {
  const turn = smoothstep01((s - turnFrom) / (turnTo - turnFrom));
  const env = smoothstep01((s - firstS * 0.4) / (firstS * 0.6)) * (1 - smoothstep01((s - turnTo) / 500));
  const wiggle = Math.sin((Math.PI * (s - firstS)) / ROUTE.spacing + 0.9) * ROUTE.meander * env;
  return ROUTE.headingStart + (ROUTE.headingEnd - ROUTE.headingStart) * turn + wiggle;
}

const cache = new Map<string, RideRoute>();

/**
 * Build (or fetch) the route for a project list: `featured` monoliths along the way, the rest in the ring at the end.
 * Deterministic: the scene and the DOM get identical routes from the same list.
 */
export function buildRoute(featured: number, rest: number): RideRoute {
  const key = `${featured}:${rest}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const firstS = ROUTE.leadIn + ROUTE.dwellAhead;
  const lastS = firstS + Math.max(0, featured - 1) * ROUTE.spacing;
  const end = lastS + ROUTE.toEnd;
  const length = end + ROUTE.overrun;
  const ds = ROUTE.ds;
  const count = Math.ceil(length / ds) + 1;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const tx = new Float32Array(count);
  const tz = new Float32Array(count);
  const ground = new Float32Array(count);
  const swim = new Float32Array(count);
  const curve = new Float32Array(count);

  // Integrate the heading.
  const turnFrom = firstS * 0.5;
  const turnTo = end - 80;
  let x = ROUTE.startX;
  let z = ROUTE.startZ;
  let prevH = headingAt(0, firstS, turnFrom, turnTo);
  for (let i = 0; i < count; i++) {
    const s = i * ds;
    const h = headingAt(s, firstS, turnFrom, turnTo);
    xs[i] = x;
    zs[i] = z;
    tx[i] = -Math.sin(h);
    tz[i] = -Math.cos(h);
    curve[i] = i === 0 ? 0 : (h - prevH) / ds;
    prevH = h;
    ground[i] = duneAt(x, z);
    // Midpoint step for a smoother integral.
    const hm = headingAt(s + ds * 0.5, firstS, turnFrom, turnTo);
    x += -Math.sin(hm) * ds;
    z += -Math.cos(hm) * ds;
  }

  // The swim surface: the dunes with the crests shaved and the swells smoothed, so the worm never floats over a
  // trough and the rider rolls over the dunes like an ocean swell.
  const tmp = new Float32Array(count);
  const win = (n: number, src: Float32Array, dst: Float32Array, op: "min" | "avg") => {
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - n);
      const b = Math.min(count - 1, i + n);
      let v = op === "min" ? Infinity : 0;
      for (let j = a; j <= b; j++) v = op === "min" ? Math.min(v, src[j]) : v + src[j];
      dst[i] = op === "min" ? v : v / (b - a + 1);
    }
  };
  win(7, ground, tmp, "min");
  win(14, tmp, swim, "avg");
  win(14, swim, tmp, "avg");
  win(10, tmp, swim, "avg");

  const p = makePoint();
  const sample = (s: number) => samplePoint({ xs, zs, tx, tz, ground, swim, curve, count }, s, p);

  // Monoliths: on the rider's right, nudged along and across to a flat footing whose base can be seen from the dwell
  // point (no dune crest in between), so each stone stands whole in its shot.
  const stops: RouteStop[] = [];
  const cam = makePoint();
  const camAt = (s: number) => samplePoint({ xs, zs, tx, tz, ground, swim, curve, count }, s, cam);
  for (let i = 0; i < featured; i++) {
    const s0 = firstS + i * ROUTE.spacing;
    const side = 1;
    let best: { s: number; lat: number; score: number; x: number; z: number } = { s: s0, lat: ROUTE.lateral, score: Infinity, x: 0, z: 0 };
    for (let ds2 = -60; ds2 <= 60; ds2 += 15) {
      for (let lat = ROUTE.lateral - 15; lat <= ROUTE.lateral + 35; lat += 10) {
        sample(s0 + ds2);
        // Right of the path is (-tz, tx) in this frame.
        const rx = -p.tz * side;
        const rz = p.tx * side;
        const cx = p.x + rx * lat;
        const cz = p.z + rz * lat;
        let lo = Infinity;
        let hi = -Infinity;
        for (const [ox, oz] of FOOT) {
          const h = duneAt(cx + ox, cz + oz);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        // Line of sight from the rider at the dwell point to the stone's lower third.
        camAt(s0 + ds2 - ROUTE.dwellAhead);
        const ex = cam.x;
        const ez = cam.z;
        const ey = cam.swim + 25;
        const ty = lo + 14;
        let occl = -Infinity;
        for (let k = 1; k < 16; k++) {
          const f = k / 16;
          const lx = ex + (cx - ex) * f;
          const lz = ez + (cz - ez) * f;
          occl = Math.max(occl, duneAt(lx, lz) - (ey + (ty - ey) * f));
        }
        const score = hi - lo + Math.max(0, occl + 3) * 0.6 + Math.abs(ds2) * 0.02 + Math.abs(lat - ROUTE.lateral) * 0.03;
        if (score < best.score) best = { s: s0 + ds2, lat, score, x: cx, z: cz };
      }
    }
    const dwell = best.s - ROUTE.dwellAhead;
    sample(dwell);
    const yaw = Math.atan2(p.x - best.x, p.z - best.z);
    stops.push({ k: i, kind: "monolith", project: i, dwell, progress: PROGRESS.first + i * PROGRESS.step, s: best.s, x: best.x, z: best.z, side, yaw });
  }

  // The ring at the end: the rest of the work stands in an arc around the eruption, opening toward the rider.
  sample(end);
  const ringX = p.x + p.tx * ROUTE.ringAhead;
  const ringZ = p.z + p.tz * ROUTE.ringAhead;
  const ring: RingStone[] = [];
  const baseA = Math.atan2(-p.tx, -p.tz);
  const n = Math.max(rest, 1);
  for (let i = 0; i < rest; i++) {
    // Spread over 250° of the circle, centred on the far side, so the near side stays open.
    const f = n === 1 ? 0.5 : i / (n - 1);
    const a = baseA + (f - 0.5) * 250 * DEG;
    const sx = ringX + Math.sin(a) * ROUTE.ringRadius;
    const sz = ringZ + Math.cos(a) * ROUTE.ringRadius;
    // Each stone faces the rider's resting point, not the centre, so every face can be read from the end.
    const yaw = Math.atan2(p.x - sx, p.z - sz);
    ring.push({ project: featured + i, x: sx, z: sz, yaw, scale: 0.62 + 0.08 * Math.sin(i * 2.7) });
  }
  sample(end - 150);
  stops.push({
    k: featured,
    kind: "ring",
    project: featured,
    dwell: end - 150,
    progress: PROGRESS.ring,
    s: end,
    x: ringX,
    z: ringZ,
    side: 0,
    yaw: Math.atan2(p.x - ringX, p.z - ringZ),
  });

  const route: RideRoute = { key, length, count, xs, zs, tx, tz, ground, swim, curve, stops, ring, end, ringX, ringZ, featured };
  cache.set(key, route);
  return route;
}

/** Footprint samples for flat-ground checks (offsets in world units). */
const FOOT: readonly (readonly [number, number])[] = [
  [0, 0],
  [-22, 0],
  [22, 0],
  [0, -8],
  [0, 8],
  [-16, -8],
  [16, 8],
  [-16, 8],
  [16, -8],
];

type Arrays = Pick<RideRoute, "xs" | "zs" | "tx" | "tz" | "ground" | "swim" | "curve" | "count">;

/** Sample the route at a distance (clamped to the ends). Allocation-free: writes into `out`. */
export function samplePoint(r: Arrays, s: number, out: RoutePoint): RoutePoint {
  const f = Math.min(Math.max(s / ROUTE.ds, 0), r.count - 1.0001);
  const i = Math.floor(f);
  const t = f - i;
  const j = i + 1;
  out.x = r.xs[i] + (r.xs[j] - r.xs[i]) * t;
  out.z = r.zs[i] + (r.zs[j] - r.zs[i]) * t;
  let ux = r.tx[i] + (r.tx[j] - r.tx[i]) * t;
  let uz = r.tz[i] + (r.tz[j] - r.tz[i]) * t;
  const l = Math.hypot(ux, uz) || 1;
  ux /= l;
  uz /= l;
  out.tx = ux;
  out.tz = uz;
  out.ground = r.ground[i] + (r.ground[j] - r.ground[i]) * t;
  out.swim = r.swim[i] + (r.swim[j] - r.swim[i]) * t;
  out.curve = r.curve[i] + (r.curve[j] - r.curve[i]) * t;
  // Before the start and past the end the path runs straight on.
  if (s < 0) {
    out.x += ux * s;
    out.z += uz * s;
  }
  return out;
}

export function sampleRoute(r: RideRoute, s: number, out: RoutePoint) {
  return samplePoint(r, s, out);
}

/** Slow at both ends, fastest in the middle: k = 1 stops dead at the ends. */
const dwellEase = (t: number, k = 0.86) => t - (k * Math.sin(2 * Math.PI * t)) / (2 * Math.PI);

/** Route distance of the rider (the camera) for a scroll progress 0..1. */
export function distanceAt(r: RideRoute, progress: number): number {
  const stops = r.stops;
  if (!stops.length) return 0;
  const p = Math.min(Math.max(progress, 0), 1);
  const first = stops[0];
  if (p <= first.progress) return first.dwell * dwellEase(p / first.progress, 0.6);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (p <= b.progress) return a.dwell + (b.dwell - a.dwell) * dwellEase((p - a.progress) / (b.progress - a.progress));
  }
  const last = stops[stops.length - 1];
  if (p <= PROGRESS.rest) return last.dwell + (r.end - last.dwell) * dwellEase((p - last.progress) / (PROGRESS.rest - last.progress), 0.98);
  return r.end;
}

/** The stop whose stretch of the ride contains this progress (switching halfway between stops), or -1 before the first. */
export function stopAt(r: RideRoute, progress: number): number {
  const stops = r.stops;
  if (!stops.length || progress < stops[0].progress * 0.55) return -1;
  for (let i = 0; i < stops.length - 1; i++) {
    if (progress < (stops[i].progress + stops[i + 1].progress) / 2) return i;
  }
  return stops.length - 1;
}
