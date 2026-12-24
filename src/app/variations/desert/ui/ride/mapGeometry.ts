import { duneAt, samplePoint, makePoint, type RideRoute } from "../../_scene/lanes/ride/route";

/*
 * The sand-table map's geometry (#13): the route turned so it leaves upward, fitted into a unit square, with the
 * dunes under it as contour lines and a soft relief. Computed once per route on the client and cached.
 */

export interface MapGeometry {
  /** World → map (0..1, y down). */
  toMap(x: number, z: number, out: { x: number; y: number }): { x: number; y: number };
  /** The route as an SVG path in a 1000 × 1000 box, up to the resting point. */
  readonly path: string;
  /** Contour segments per level in map units (x1, y1, x2, y2, …), index contours flagged. */
  readonly contours: { major: boolean; segs: Float32Array }[];
  /** Relief shading on a small grid (0..1), `res` × `res`. */
  readonly relief: Float32Array;
  readonly res: number;
}

const cache = new Map<string, MapGeometry>();

export function mapGeometry(route: RideRoute): MapGeometry {
  const hit = cache.get(route.key);
  if (hit) return hit;

  // Up on the map is the way the ride leaves; right is the rider's right.
  const tx0 = route.tx[0];
  const tz0 = route.tz[0];
  const rx0 = -tz0;
  const rz0 = tx0;
  const ox = route.xs[0];
  const oz = route.zs[0];
  const local = (x: number, z: number) => ({ u: (x - ox) * rx0 + (z - oz) * rz0, v: -((x - ox) * tx0 + (z - oz) * tz0) });

  // Fit the route, its stones and the ring into a square with a margin.
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  const grow = (x: number, z: number) => {
    const { u, v } = local(x, z);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  };
  const pt = makePoint();
  for (let s = 0; s <= route.end; s += 20) {
    samplePoint(route, s, pt);
    grow(pt.x, pt.z);
  }
  for (const st of route.stops) grow(st.x, st.z);
  for (const r of route.ring) grow(r.x, r.z);
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const half = (Math.max(maxU - minU, maxV - minV) / 2) * 1.2 + 40;

  const toMap = (x: number, z: number, out: { x: number; y: number }) => {
    const u = (x - ox) * rx0 + (z - oz) * rz0;
    const v = -((x - ox) * tx0 + (z - oz) * tz0);
    out.x = (u - cu + half) / (2 * half);
    out.y = (v - cv + half) / (2 * half);
    return out;
  };
  // A world point from map units (for sampling the dunes).
  const toWorld = (mx: number, my: number) => {
    const u = mx * 2 * half + cu - half;
    const v = my * 2 * half + cv - half;
    // u = d·r0, v = -(d·t0)  →  d = u r0 - v t0
    return { x: ox + u * rx0 - v * tx0, z: oz + u * rz0 - v * tz0 };
  };

  // The route as an SVG path.
  const m = { x: 0, y: 0 };
  const parts: string[] = [];
  for (let s = 0; s <= route.end; s += 10) {
    samplePoint(route, s, pt);
    toMap(pt.x, pt.z, m);
    parts.push(`${parts.length ? "L" : "M"}${(m.x * 1000).toFixed(1)} ${(m.y * 1000).toFixed(1)}`);
  }
  const path = parts.join("");

  // Heights on a grid, then contours (marching squares) and relief.
  const N = 110;
  const H = new Float32Array((N + 1) * (N + 1));
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const w = toWorld(i / N, j / N);
      const h = duneAt(w.x, w.z);
      H[j * (N + 1) + i] = h;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  const step = Math.max(2, (hi - lo) / 16);
  const contours: { major: boolean; segs: Float32Array }[] = [];
  const first = Math.ceil(lo / step) * step;
  let li = 0;
  for (let L = first; L < hi; L += step, li++) {
    const segs: number[] = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = H[j * (N + 1) + i];
        const b = H[j * (N + 1) + i + 1];
        const c = H[(j + 1) * (N + 1) + i + 1];
        const d = H[(j + 1) * (N + 1) + i];
        const code = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const x0 = i / N;
        const y0 = j / N;
        const k = 1 / N;
        const top = () => [x0 + ((L - a) / (b - a)) * k, y0];
        const right = () => [x0 + k, y0 + ((L - b) / (c - b)) * k];
        const bottom = () => [x0 + ((L - d) / (c - d)) * k, y0 + k];
        const left = () => [x0, y0 + ((L - a) / (d - a)) * k];
        const add = (p: number[], q: number[]) => segs.push(p[0], p[1], q[0], q[1]);
        switch (code) {
          case 1:
          case 14:
            add(left(), bottom());
            break;
          case 2:
          case 13:
            add(bottom(), right());
            break;
          case 3:
          case 12:
            add(left(), right());
            break;
          case 4:
          case 11:
            add(top(), right());
            break;
          case 5:
            add(left(), top());
            add(bottom(), right());
            break;
          case 6:
          case 9:
            add(top(), bottom());
            break;
          case 7:
          case 8:
            add(left(), top());
            break;
          case 10:
            add(top(), right());
            add(left(), bottom());
            break;
        }
      }
    }
    contours.push({ major: li % 4 === 0, segs: Float32Array.from(segs) });
  }

  // Relief: light from the upper left of the map, as on a lit table.
  const relief = new Float32Array((N + 1) * (N + 1));
  const cell = (2 * half) / N;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const hx = H[j * (N + 1) + Math.min(i + 1, N)] - H[j * (N + 1) + Math.max(i - 1, 0)];
      const hy = H[Math.min(j + 1, N) * (N + 1) + i] - H[Math.max(j - 1, 0) * (N + 1) + i];
      const nx = -hx / (2 * cell);
      const ny = -hy / (2 * cell);
      const l = Math.hypot(nx, ny, 1);
      const shade = (nx * -0.6 + ny * -0.55 + 0.58) / l;
      relief[j * (N + 1) + i] = Math.min(Math.max(shade, 0), 1);
    }
  }

  const geo: MapGeometry = { toMap, path, contours, relief, res: N + 1 };
  cache.set(route.key, geo);
  return geo;
}
