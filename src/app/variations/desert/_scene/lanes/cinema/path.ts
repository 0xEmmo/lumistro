import * as THREE from "three";

/*
 * A worm's path through the sand: a centripetal Catmull-Rom curve resampled by arc length, with rotation-minimising
 * frames so the body never twists, and the arc lengths where it first breaks the surface and dives back under.
 */

export const PATH_SAMPLES = 1000;

export type Ground = (x: number, z: number) => number;

export interface WormPath {
  points: Float32Array;
  tangents: Float32Array;
  normals: Float32Array;
  binormals: Float32Array;
  /** Arc length of the whole path (world units). */
  length: number;
  /** Arc length where the path first rises above the sand, where it goes back under, and its highest point. */
  uEmerge: number;
  uDive: number;
  uApex: number;
  /** Body radius and length (world units), and cruise speed (units per second). */
  radius: number;
  bodyLength: number;
  speed: number;
}

export function buildPath(control: THREE.Vector3[], radius: number, bodyLength: number, speed: number, ground: Ground): WormPath {
  const curve = new THREE.CatmullRomCurve3(control, false, "centripetal");
  curve.arcLengthDivisions = 1600;
  const pts = curve.getSpacedPoints(PATH_SAMPLES - 1);
  const length = curve.getLength();
  const n = PATH_SAMPLES;
  const points = new Float32Array(n * 3);
  const tangents = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const binormals = new Float32Array(n * 3);
  pts.forEach((p, i) => p.toArray(points, i * 3));

  const T: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)];
    const b = pts[Math.min(i + 1, n - 1)];
    T.push(b.clone().sub(a).normalize());
  }
  // Rotation-minimising frames by double reflection (Wang et al. 2008).
  const N: THREE.Vector3[] = [];
  const ref = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  N.push(ref.clone().sub(T[0].clone().multiplyScalar(ref.dot(T[0]))).normalize());
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const rL = new THREE.Vector3();
  const tL = new THREE.Vector3();
  for (let i = 0; i < n - 1; i++) {
    v1.subVectors(pts[i + 1], pts[i]);
    const c1 = v1.dot(v1) || 1e-6;
    rL.copy(N[i]).addScaledVector(v1, (-2 / c1) * v1.dot(N[i]));
    tL.copy(T[i]).addScaledVector(v1, (-2 / c1) * v1.dot(T[i]));
    v2.subVectors(T[i + 1], tL);
    const c2 = v2.dot(v2);
    const next = rL.clone();
    if (c2 > 1e-10) next.addScaledVector(v2, (-2 / c2) * v2.dot(rL));
    N.push(next.normalize());
  }
  const b = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    T[i].toArray(tangents, i * 3);
    N[i].toArray(normals, i * 3);
    b.crossVectors(T[i], N[i]).toArray(binormals, i * 3);
  }

  let uEmerge = length * 0.3;
  let uDive = length * 0.7;
  let uApex = length * 0.5;
  let above = false;
  let best = -Infinity;
  let found = false;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const d = p.y - ground(p.x, p.z);
    const u = (i / (n - 1)) * length;
    if (!above && d > 0) {
      above = true;
      if (!found) {
        uEmerge = u;
        found = true;
      }
    } else if (above && d < 0 && found) {
      uDive = u;
      above = false;
      break;
    }
    if (above && p.y > best) {
      best = p.y;
      uApex = u;
    }
  }
  return { points, tangents, normals, binormals, length, uEmerge, uDive, uApex, radius, bodyLength, speed };
}

/** Position and frame at arc length u (extrapolated straight past either end). */
export function frameAt(path: WormPath, u: number, P: THREE.Vector3, T: THREE.Vector3, N: THREE.Vector3, B: THREE.Vector3) {
  const f = (u / path.length) * (PATH_SAMPLES - 1);
  if (f <= 0 || f >= PATH_SAMPLES - 1) {
    const i = f <= 0 ? 0 : PATH_SAMPLES - 1;
    const extra = f <= 0 ? u : u - path.length;
    T.fromArray(path.tangents, i * 3);
    P.fromArray(path.points, i * 3).addScaledVector(T, extra);
    N.fromArray(path.normals, i * 3);
    B.fromArray(path.binormals, i * 3);
    return;
  }
  const i0 = Math.floor(f);
  const t = f - i0;
  const o0 = i0 * 3;
  const o1 = o0 + 3;
  const a = path.points;
  P.set(a[o0] + (a[o1] - a[o0]) * t, a[o0 + 1] + (a[o1 + 1] - a[o0 + 1]) * t, a[o0 + 2] + (a[o1 + 2] - a[o0 + 2]) * t);
  const tg = path.tangents;
  T.set(tg[o0] + (tg[o1] - tg[o0]) * t, tg[o0 + 1] + (tg[o1 + 1] - tg[o0 + 1]) * t, tg[o0 + 2] + (tg[o1 + 2] - tg[o0 + 2]) * t).normalize();
  const nm = path.normals;
  N.set(nm[o0] + (nm[o1] - nm[o0]) * t, nm[o0 + 1] + (nm[o1 + 1] - nm[o0 + 1]) * t, nm[o0 + 2] + (nm[o1 + 2] - nm[o0 + 2]) * t);
  // Re-orthogonalise against the interpolated tangent.
  N.addScaledVector(T, -N.dot(T)).normalize();
  B.crossVectors(T, N);
}

/**
 * The classic breach: the body runs in under the sand along `approach`, rises at P, arcs over along `arch` and dives.
 * R is the body radius; the arc is about 5.4 R high and 9.5 R long.
 */
export function breachPath(
  P: THREE.Vector3,
  approach: THREE.Vector3,
  arch: THREE.Vector3,
  R: number,
  speed: number,
  ground: Ground,
  opts: { height?: number; span?: number; bodyLength?: number } = {},
): { path: WormPath; dive: THREE.Vector3 } {
  const H = R * (opts.height ?? 5.4);
  const D = R * (opts.span ?? 9.5);
  const up = new THREE.Vector3(0, 1, 0);
  const at = (base: THREE.Vector3, a: number, h: number, f: number) => base.clone().addScaledVector(approach, a).addScaledVector(up, h).addScaledVector(arch, f);
  const Q = P.clone().addScaledVector(arch, D);
  Q.y = ground(Q.x, Q.z) - R * 0.1;
  const pts = [
    at(P, R * 24, -R * 5.5, 0),
    at(P, R * 9, -R * 3.6, 0),
    at(P, R * 2.2, -R * 1.6, 0),
    at(P, 0, -R * 0.15, 0),
    at(P, 0, H * 0.42, D * 0.04),
    at(P, 0, H, D * 0.38),
    at(P, 0, H * 0.6, D * 0.78),
    Q.clone(),
    Q.clone().addScaledVector(arch, R * 2.4).addScaledVector(up, -R * 2.8),
    Q.clone().addScaledVector(arch, R * 6.5).addScaledVector(up, -R * 9),
    Q.clone().addScaledVector(arch, R * 16).addScaledVector(up, -R * 16),
  ];
  return { path: buildPath(pts, R, R * (opts.bodyLength ?? 19), speed, ground), dive: Q };
}
