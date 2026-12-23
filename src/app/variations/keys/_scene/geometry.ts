import * as THREE from "three";

/**
 * Procedural geometry for the keyboard. Everything is lofted from rounded-rectangle
 * rings that share one parameterisation, so corresponding points line up from ring
 * to ring and the surfaces shade smoothly without seams.
 */

type Pt = [x: number, z: number, nx: number, nz: number];

export type Counts = { nx: number; nz: number; nc: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Points around a rounded rectangle with half sizes a, b and corner radius r, centred at z = zc. */
export function ringPoints(a: number, b: number, r: number, zc: number, { nx, nz, nc }: Counts): Pt[] {
  const pts: Pt[] = [];
  const ea = a - r;
  const eb = b - r;
  const H = Math.PI / 2;
  for (let k = 0; k < nz; k++) pts.push([a, lerp(eb, -eb, k / nz) + zc, 1, 0]);
  for (let k = 0; k < nc; k++) {
    const t = (k / nc) * H;
    const dx = Math.cos(t), dz = -Math.sin(t);
    pts.push([ea + r * dx, -eb + r * dz + zc, dx, dz]);
  }
  for (let k = 0; k < nx; k++) pts.push([lerp(ea, -ea, k / nx), -b + zc, 0, -1]);
  for (let k = 0; k < nc; k++) {
    const t = (k / nc) * H;
    const dx = -Math.sin(t), dz = -Math.cos(t);
    pts.push([-ea + r * dx, -eb + r * dz + zc, dx, dz]);
  }
  for (let k = 0; k < nz; k++) pts.push([-a, lerp(-eb, eb, k / nz) + zc, -1, 0]);
  for (let k = 0; k < nc; k++) {
    const t = (k / nc) * H;
    const dx = -Math.cos(t), dz = Math.sin(t);
    pts.push([-ea + r * dx, eb + r * dz + zc, dx, dz]);
  }
  for (let k = 0; k < nx; k++) pts.push([lerp(-ea, ea, k / nx), b + zc, 0, 1]);
  for (let k = 0; k < nc; k++) {
    const t = (k / nc) * H;
    const dx = Math.sin(t), dz = Math.cos(t);
    pts.push([ea + r * dx, eb + r * dz + zc, dx, dz]);
  }
  return pts;
}

/** Builds an indexed geometry from rows of vertices, joining each row to the next. */
class Loft {
  positions: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  private n: number;
  constructor(n: number) {
    this.n = n;
  }
  /** Adds a ring of n vertices and returns its first index. */
  ring(xyz: (i: number) => [number, number, number], uv: (i: number) => [number, number] = () => [0, 0]) {
    const start = this.positions.length / 3;
    for (let i = 0; i < this.n; i++) {
      const p = xyz(i);
      this.positions.push(p[0], p[1], p[2]);
      const t = uv(i);
      this.uvs.push(t[0], t[1]);
    }
    return start;
  }
  point(p: [number, number, number], uv: [number, number] = [0, 0]) {
    const start = this.positions.length / 3;
    this.positions.push(p[0], p[1], p[2]);
    this.uvs.push(uv[0], uv[1]);
    return start;
  }
  join(r0: number, r1: number) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = r0 + i, b = r0 + j, c = r1 + j, d = r1 + i;
      this.indices.push(a, b, c, a, c, d);
    }
  }
  fan(r0: number, centre: number) {
    const n = this.n;
    for (let i = 0; i < n; i++) this.indices.push(r0 + i, r0 + ((i + 1) % n), centre);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    return g;
  }
}

/** Reverses the triangle winding when a sample face points the wrong way. */
function orient(g: THREE.BufferGeometry, tri: number, expected: THREE.Vector3) {
  const idx = g.index!;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const a = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(tri * 3));
  const b = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(tri * 3 + 1));
  const c = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(tri * 3 + 2));
  const n = b.clone().sub(a).cross(c.clone().sub(a));
  if (n.dot(expected) < 0) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const t = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = t;
    }
    idx.needsUpdate = true;
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Keycaps                                                                                   */
/* ----------------------------------------------------------------------------------------- */

const GAP = 0.06;
const INSET_SIDE = 0.13;
const INSET_FRONT = 0.15;
const INSET_BACK = 0.085;
const FILLET = 0.045;

/** Height at the centre of the top, and how much the top leans back (y per unit of z). */
const PROFILE = [
  { h: 0.5, tilt: 0.22 },
  { h: 0.45, tilt: 0.1 },
  { h: 0.42, tilt: 0 },
  { h: 0.44, tilt: -0.08 },
  { h: 0.44, tilt: -0.08 },
];

export type CapTop = {
  /** Half width and half depth of the printable top. */
  a: number;
  b: number;
  /** Z offset of the top's centre from the footprint's centre (negative is toward the back). */
  zc: number;
  /** Height of the top edge at the centre. */
  h: number;
};

export function capTop(w: number, d: number, row: number, macro = false): CapTop {
  const baseA = (w - GAP) / 2;
  const baseB = (d - GAP) / 2;
  const p = macro ? { h: 0.46, tilt: 0 } : PROFILE[row] ?? PROFILE[2];
  return {
    a: baseA - INSET_SIDE,
    b: baseB - (INSET_FRONT + INSET_BACK) / 2,
    zc: (INSET_BACK - INSET_FRONT) / 2,
    h: p.h,
  };
}

const capCache = new Map<string, THREE.BufferGeometry>();

/** Frees the shared keycap geometries (called when the scene is torn down). */
export function disposeGeometryCache() {
  for (const g of capCache.values()) g.dispose();
  capCache.clear();
}

/**
 * A sculpted keycap: tapered walls, a rounded top edge and a dished top.
 * Its UVs map the top to [0,1] (v = 1 at the back) and clamp the walls to the top's edge,
 * so a legend cell can be placed on the top with the walls sampling only its border colour.
 */
export function keycapGeometry(w: number, d: number, row: number, macro = false): THREE.BufferGeometry {
  const key = `${w}:${d}:${row}:${macro}`;
  const hit = capCache.get(key);
  if (hit) return hit;

  const baseA = (w - GAP) / 2;
  const baseB = (d - GAP) / 2;
  const baseR = 0.075;
  const top = capTop(w, d, row, macro);
  const topR = Math.min(0.11, top.a * 0.9, top.b * 0.9);
  const tilt = macro ? 0 : (PROFILE[row] ?? PROFILE[2]).tilt;
  const dish = macro ? 0.045 : w > 2.3 ? 0.022 : 0.035;
  const mode: "x" | "z" | "sphere" = macro ? "sphere" : w > 2.3 ? "z" : "x";

  const step = 0.07;
  const counts: Counts = {
    nx: Math.max(3, Math.ceil((2 * (top.a - topR)) / step)),
    nz: Math.max(3, Math.ceil((2 * (top.b - topR)) / step)),
    nc: 7,
  };
  const topY = (x: number, zr: number) => {
    let dy = 0;
    if (mode === "x") dy = -dish * (1 - Math.min(1, (x / top.a) ** 2));
    else if (mode === "z") dy = -dish * (1 - Math.min(1, (zr / top.b) ** 2));
    else dy = -dish * (1 - Math.min(1, (x / top.a) ** 2 + (zr / top.b) ** 2));
    return top.h + dy - tilt * zr;
  };
  const uvOf = (x: number, z: number): [number, number] => [
    THREE.MathUtils.clamp((x + top.a) / (2 * top.a), 0, 1),
    THREE.MathUtils.clamp((top.b - (z - top.zc)) / (2 * top.b), 0, 1),
  ];

  const base = ringPoints(baseA, baseB, baseR, 0, counts);
  const edge = ringPoints(top.a, top.b, topR, top.zc, counts);
  const wallTop = ringPoints(top.a + FILLET, top.b + FILLET, topR + FILLET, top.zc, counts);
  const n = base.length;
  const edgeH = edge.map((p) => topY(p[0], p[1] - top.zc));

  const loft = new Loft(n);
  const rings: number[] = [];

  // Walls: straight taper from the footprint up to the start of the fillet, with a hint of belly.
  const WALL = 5;
  for (let k = 0; k <= WALL; k++) {
    const t = k / WALL;
    const bulge = Math.sin(Math.PI * t) * 0.012;
    rings.push(
      loft.ring(
        (i) => {
          const p0 = base[i], p1 = wallTop[i];
          const x = lerp(p0[0], p1[0], t) + p1[2] * bulge;
          const z = lerp(p0[1], p1[1], t) + p1[3] * bulge;
          return [x, t * (edgeH[i] - FILLET), z];
        },
        (i) => uvOf(lerp(base[i][0], wallTop[i][0], t), lerp(base[i][1], wallTop[i][1], t)),
      ),
    );
  }
  // Fillet: a quarter round from the wall onto the top.
  const FIL = 5;
  for (let k = 1; k <= FIL; k++) {
    const th = (k / FIL) * (Math.PI / 2);
    const off = FILLET * Math.cos(th);
    rings.push(
      loft.ring(
        (i) => {
          const p = edge[i];
          return [p[0] + p[2] * off, edgeH[i] - FILLET + FILLET * Math.sin(th), p[1] + p[3] * off];
        },
        (i) => uvOf(edge[i][0] + edge[i][2] * off, edge[i][1] + edge[i][3] * off),
      ),
    );
  }
  // Top: concentric rings toward the centre of the dish.
  const scales = [0.9, 0.78, 0.64, 0.5, 0.36, 0.22, 0.1];
  for (const s of scales) {
    const pts = ringPoints(top.a * s, top.b * s, topR * s, top.zc, counts);
    rings.push(
      loft.ring(
        (i) => [pts[i][0], topY(pts[i][0], pts[i][1] - top.zc), pts[i][1]],
        (i) => uvOf(pts[i][0], pts[i][1]),
      ),
    );
  }
  const centre = loft.point([0, topY(0, 0), top.zc], uvOf(0, top.zc));
  for (let r = 0; r < rings.length - 1; r++) loft.join(rings[r], rings[r + 1]);
  loft.fan(rings[rings.length - 1], centre);

  const g = loft.build();
  // First wall triangle sits on the right edge: its normal should point +x.
  orient(g, 0, new THREE.Vector3(1, 0, 0));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  capCache.set(key, g);
  return g;
}

/* ----------------------------------------------------------------------------------------- */
/* Cases                                                                                     */
/* ----------------------------------------------------------------------------------------- */

export type CaseSpec = {
  /** Half sizes of the well the keys sit in. */
  innerA: number;
  innerB: number;
  /** Width of the bezel around the well. */
  bezel: number;
  innerR: number;
  outerR: number;
  /** Heights: rim top, plate, bottom. */
  rimY: number;
  plateY: number;
  bottomY: number;
};

/**
 * A machined case swept around the well: inner wall, a diamond-cut chamfer on both rim
 * edges, a flat rim, a slightly drafted outer wall and a softened bottom edge.
 * Rings are duplicated at every crease so the chamfers catch light as separate facets.
 */
export function caseGeometry(s: CaseSpec): THREE.BufferGeometry {
  const counts: Counts = { nx: 64, nz: 22, nc: 12 };
  type R = { a: number; b: number; r: number; y: number };
  const inner = (off: number, y: number): R => ({ a: s.innerA + off, b: s.innerB + off, r: s.innerR + off, y });
  const outer = (inset: number, y: number): R => ({
    a: s.innerA + s.bezel - inset,
    b: s.innerB + s.bezel - inset,
    r: s.outerR - inset,
    y,
  });
  const c1 = 0.035; // inner chamfer
  const c2 = 0.06; // outer chamfer
  const c3 = 0.05; // bottom edge
  const draft = 0.025;
  const segments: R[][] = [
    [inner(0, s.plateY - 0.02), inner(0, s.rimY - c1)],
    [inner(0, s.rimY - c1), inner(c1, s.rimY)],
    [inner(c1, s.rimY), outer(c2, s.rimY)],
    [outer(c2, s.rimY), outer(0, s.rimY - c2)],
    [outer(0, s.rimY - c2), outer(draft, s.bottomY + c3)],
    [outer(draft, s.bottomY + c3), outer(draft + c3, s.bottomY)],
    [outer(draft + c3, s.bottomY), inner(0.2, s.bottomY)],
  ];
  const probe = ringPoints(1, 1, 0.2, 0, counts);
  const loft = new Loft(probe.length);
  let firstOuterTri = 0;
  segments.forEach((seg, si) => {
    let prev = -1;
    seg.forEach((ring) => {
      const pts = ringPoints(ring.a, ring.b, ring.r, 0, counts);
      const idx = loft.ring((i) => [pts[i][0], ring.y, pts[i][1]]);
      if (prev >= 0) {
        if (si === 4) firstOuterTri = loft.indices.length / 3;
        loft.join(prev, idx);
      }
      prev = idx;
    });
  });
  const g = loft.build();
  orient(g, firstOuterTri, new THREE.Vector3(1, 0, 0));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** A flat rounded rectangle facing up, used for the plate. */
export function plateGeometry(a: number, b: number, r: number, y: number): THREE.BufferGeometry {
  const counts: Counts = { nx: 48, nz: 16, nc: 8 };
  const pts = ringPoints(a, b, r, 0, counts);
  const loft = new Loft(pts.length);
  const ring = loft.ring((i) => [pts[i][0], y, pts[i][1]]);
  const c = loft.point([0, y, 0]);
  loft.fan(ring, c);
  const g = loft.build();
  orient(g, 0, new THREE.Vector3(0, 1, 0));
  g.computeVertexNormals();
  return g;
}
