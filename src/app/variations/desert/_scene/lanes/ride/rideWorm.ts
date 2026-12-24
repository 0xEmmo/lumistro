import * as THREE from "three";
import { DUNE_GLSL, NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";

/*
 * The worm you ride (#1): the front of a colossal body surfing half-submerged, rebuilt every frame from a spine the
 * ride supplies. A blunt, closed head with three petal seams (spice light leaks between them), a smooth collar, then
 * overlapping armour rings, each tucked under the one in front with a raised leading lip, and grooves running the
 * length of the body. Sand packs into the creases and coats it where it meets the dune.
 *
 * Kept deliberately self-contained: the ride only calls update(centerAt) and reads the arrays, so a more detailed
 * body with the same spine input can replace it.
 */

export const WORM = {
  /** Body radius. */
  R: 17,
  /** Modelled length behind the tip (the rest trails off out of sight under the sand). */
  length: 190,
  cap: 1.05,
  collar: 0.75,
  /** Plate length in units of R. */
  plate: 0.56,
} as const;

const PLATE_Q = [0, 0.4, 0.74, 0.86, 0.92];

const VERT = /* glsl */ `
attribute float aU;
attribute float aQ;
attribute float aTh;
varying vec3 vWorld;
varying vec3 vN;
varying float vU;
varying float vQ;
varying float vTh;
varying float vAbove;
${NOISE_GLSL}
${DUNE_GLSL}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vU = aU;
  vQ = aQ;
  vTh = aTh;
  float sh = 0.0;
  vAbove = wp.y - duneHeight(wp.xz, false, sh);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WORM_R = WORM.R.toFixed(1);
const WORM_LEN = WORM.length.toFixed(1);

const FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform float uTime;
uniform float uSpeed;
uniform float uHeadU;
varying vec3 vWorld;
varying vec3 vN;
varying float vU;
varying float vQ;
varying float vTh;
varying float vAbove;
${NOISE_GLSL}
${SKY_GLSL}

void main() {
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = uSunDir;
  // Linear palette: dark, leathery hide; dust the colour of the dunes.
  vec3 skin = vec3(0.085, 0.062, 0.046);
  vec3 skinLight = vec3(0.2, 0.14, 0.095);
  vec3 dust = vec3(0.46, 0.2, 0.065);

  float plate = 1.0;
  float crease = 1.0;
  float lipLine = 0.0;
  if (vQ >= 0.0) {
    // Armour rings: each tucks into darkness under the one ahead and rises to a worn, raised lip.
    plate = smoothstep(0.0, 0.62, vQ);
    lipLine = exp(-pow((vQ - 0.885) / 0.035, 2.0));
    crease = mix(0.2, 1.0, smoothstep(0.0, 0.26, vQ)) * (1.0 - 0.6 * smoothstep(0.91, 1.0, vQ));
  }
  // Surface coordinates in world units: around the body and along it.
  vec2 sp = vec2(vTh * 6.2832 * ${WORM_R}, vU * ${WORM_LEN});
  float N0y = N.y;
  float tone = vnoise(sp * 0.035 + 3.0);
  float fine = vnoise(sp * 0.8) * 0.6 + vnoise(sp * 2.2 + 5.0) * 0.4;
  float grooves = pow(0.5 + 0.5 * cos(vTh * 6.28318 * 15.0), 10.0);

  vec3 alb = mix(skin, skinLight, plate * 0.65 + lipLine * 0.35);
  alb *= (0.8 + 0.4 * tone) * (0.88 + 0.24 * fine) * (1.0 - grooves * 0.4);
  // Dust lies along the back, thinning down the flanks, and packs into the creases.
  float upw = smoothstep(0.3, 1.0, N0y);
  float dustAmt = upw * (0.5 + 0.35 * vnoise(sp * 0.07 + 9.0)) + (1.0 - crease) * 0.25;
  alb = mix(alb, dust * (0.8 + 0.2 * fine), clamp(dustAmt, 0.0, 0.8));
  // A coat of sand where the body meets the dune.
  float coat = smoothstep(4.0, -0.5, vAbove + (vnoise(vWorld.xz * 0.4 + uTime * 0.3) - 0.5) * 2.0);
  alb = mix(alb, dust, coat);

  float ndl = max(dot(N, L), 0.0);
  vec3 amb = mix(uBounce * 0.9, uSkyAmb * 1.25, 0.5 + 0.5 * N.y);
  vec3 col = alb * crease * (uSunCol * ndl * 0.85 + amb);
  // A faint oily sheen on bare hide, and the rim the low sun draws when it is ahead.
  vec3 H = normalize(L + V);
  float bare = (1.0 - dustAmt) * (1.0 - coat);
  col += uSunCol * pow(max(dot(N, H), 0.0), 40.0) * 0.05 * bare * crease;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  float back = pow(max(dot(-V, L), 0.0), 2.5);
  col += uSunCol * fres * (0.015 + 0.5 * back) * crease * (0.4 + 0.6 * upw);
  col += uSunCol * lipLine * ndl * 0.08;

  // The closed head: three petal seams with spice light leaking between them.
  if (vQ < -0.5) {
    float seam = 0.0;
    for (int k = 0; k < 3; k++) {
      float d = abs(fract(vTh - float(k) / 3.0 + 0.5) - 0.5);
      seam = max(seam, exp(-pow(d / 0.012, 2.0)));
    }
    float nearTip = smoothstep(0.08, 0.0, vU);
    col *= 1.0 - seam * 0.7;
    col += vec3(1.0, 0.42, 0.1) * seam * (0.6 + 1.6 * nearTip) * (0.8 + 0.2 * sin(uTime * 3.0));
  }

  col = mix(col, hazeFog(-V), fogFactor(dist));
  gl_FragColor = vec4(col, 1.0);
}
`;

const tmpT = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class RideWorm {
  readonly group = new THREE.Group();
  readonly rings: number;
  readonly segs: number;
  /** Body distance behind the tip for each ring, its radius, and its centre (written by update). */
  readonly us: Float32Array;
  readonly radii: Float32Array;
  readonly centers: Float32Array;
  readonly pos: Float32Array;
  readonly nrm: Float32Array;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private cosT: Float32Array;
  private sinT: Float32Array;
  private c = new THREE.Vector3();

  constructor(atmosphere: AtmosphereUniforms, level: number) {
    const R = WORM.R;
    const segs = [24, 30, 36, 44][level] ?? 36;
    const rowsU: number[] = [];
    const rowsQ: number[] = [];
    const cap = WORM.cap * R;
    const collar = WORM.collar * R;
    const capRows = level >= 2 ? 9 : 6;
    for (let i = 0; i < capRows; i++) {
      const t = i / capRows;
      rowsU.push(cap * (1 - Math.cos((t * Math.PI) / 2)) * 0.98 + (i === 0 ? 0 : 0));
      rowsQ.push(-1);
    }
    for (let i = 0; i < 3; i++) {
      rowsU.push(cap + (collar * i) / 3);
      rowsQ.push(-0.25);
    }
    const P = WORM.plate * R;
    const q = level >= 1 ? PLATE_Q : [0, 0.5, 0.86, 0.93];
    for (let u0 = cap + collar; u0 < WORM.length; u0 += P) {
      for (const f of q) {
        rowsU.push(u0 + f * P);
        rowsQ.push(f);
      }
    }
    const rings = rowsU.length;
    this.rings = rings;
    this.segs = segs;
    this.us = Float32Array.from(rowsU);
    this.radii = new Float32Array(rings);
    this.centers = new Float32Array(rings * 3);
    for (let i = 0; i < rings; i++) this.radii[i] = radiusAt(rowsU[i], rowsQ[i]);
    const count = rings * (segs + 1);
    this.pos = new Float32Array(count * 3);
    this.nrm = new Float32Array(count * 3);
    const aU = new Float32Array(count);
    const aQ = new Float32Array(count);
    const aTh = new Float32Array(count);
    this.cosT = new Float32Array(segs + 1);
    this.sinT = new Float32Array(segs + 1);
    for (let j = 0; j <= segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      this.cosT[j] = Math.cos(th);
      this.sinT[j] = Math.sin(th);
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j <= segs; j++) {
        const o = i * (segs + 1) + j;
        aU[o] = rowsU[i] / WORM.length;
        aQ[o] = rowsQ[i];
        aTh[o] = j / segs;
      }
    }
    const index: number[] = [];
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * (segs + 1) + j;
        const b = a + 1;
        const c = a + segs + 1;
        const d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aU", new THREE.BufferAttribute(aU, 1));
    this.geo.setAttribute("aQ", new THREE.BufferAttribute(aQ, 1));
    this.geo.setAttribute("aTh", new THREE.BufferAttribute(aTh, 1));
    this.geo.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...atmosphere, uSpeed: { value: 0 }, uHeadU: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.frustumCulled = false;
    mesh.name = "ride-worm";
    this.group.add(mesh);
    this.group.visible = false;
  }

  /** Rebuild the body around the spine: `centerAt(u, out)` writes the centre at body distance u behind the tip. */
  update(centerAt: (u: number, out: THREE.Vector3) => void) {
    const { rings, segs, centers, pos, nrm, us, radii, cosT, sinT } = this;
    for (let i = 0; i < rings; i++) {
      centerAt(us[i], this.c);
      centers[i * 3] = this.c.x;
      centers[i * 3 + 1] = this.c.y;
      centers[i * 3 + 2] = this.c.z;
    }
    for (let i = 0; i < rings; i++) {
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, rings - 1);
      // Forward (toward the head).
      tmpT.set(centers[i0 * 3] - centers[i1 * 3], centers[i0 * 3 + 1] - centers[i1 * 3 + 1], centers[i0 * 3 + 2] - centers[i1 * 3 + 2]);
      if (tmpT.lengthSq() < 1e-8) tmpT.set(0, 0, -1);
      tmpT.normalize();
      tmpB.crossVectors(tmpT, UP).normalize();
      tmpN.crossVectors(tmpB, tmpT);
      const r = radii[i];
      const cx = centers[i * 3];
      const cy = centers[i * 3 + 1];
      const cz = centers[i * 3 + 2];
      for (let j = 0; j <= segs; j++) {
        const o = (i * (segs + 1) + j) * 3;
        const ex = tmpN.x * cosT[j] + tmpB.x * sinT[j];
        const ey = tmpN.y * cosT[j] + tmpB.y * sinT[j];
        const ez = tmpN.z * cosT[j] + tmpB.z * sinT[j];
        pos[o] = cx + ex * r;
        pos[o + 1] = cy + ey * r;
        pos[o + 2] = cz + ez * r;
      }
    }
    // Normals from the grid (around and along), so the plate lips shade crisply.
    const stride = segs + 1;
    for (let i = 0; i < rings; i++) {
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, rings - 1);
      for (let j = 0; j < segs; j++) {
        const j0 = (j - 1 + segs) % segs;
        const j1 = (j + 1) % segs;
        const a = (i * stride + j1) * 3;
        const b = (i * stride + j0) * 3;
        const c = (i0 * stride + j) * 3;
        const d = (i1 * stride + j) * 3;
        const ax = pos[a] - pos[b];
        const ay = pos[a + 1] - pos[b + 1];
        const az = pos[a + 2] - pos[b + 2];
        const bx = pos[c] - pos[d];
        const by = pos[c + 1] - pos[d + 1];
        const bz = pos[c + 2] - pos[d + 2];
        // around × forward points outward
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        const o = (i * stride + j) * 3;
        nrm[o] = nx;
        nrm[o + 1] = ny;
        nrm[o + 2] = nz;
        if (j === 0) {
          const e = (i * stride + segs) * 3;
          nrm[e] = nx;
          nrm[e + 1] = ny;
          nrm[e + 2] = nz;
        }
      }
    }
    const pa = this.geo.getAttribute("position") as THREE.BufferAttribute;
    const na = this.geo.getAttribute("normal") as THREE.BufferAttribute;
    pa.needsUpdate = true;
    na.needsUpdate = true;
  }

  set speed(v: number) {
    this.mat.uniforms.uSpeed.value = v;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.group.removeFromParent();
  }
}

/** Radius for a ring at body distance u behind the tip; q is the plate phase (-1 head cap, -0.25 collar). */
function radiusAt(u: number, q: number) {
  const R = WORM.R;
  const cap = WORM.cap * R;
  if (q < -0.5) {
    // A blunt dome of closed petals.
    const t = Math.min(u / cap, 1);
    return R * 0.93 * Math.pow(Math.sin((t * Math.PI) / 2), 0.62) + (t < 0.02 ? 0 : 0);
  }
  if (q < 0) {
    // The collar: smooth, with a rolled rim behind the petals.
    const t = (u - cap) / (WORM.collar * R);
    return R * (0.95 + 0.04 * Math.sin(Math.PI * t));
  }
  const rise = 1 - Math.pow(1 - Math.min(q / 0.86, 1), 2.2);
  const lip = Math.exp(-Math.pow((q - 0.885) / 0.032, 2));
  const drop = q > 0.9 ? Math.min((q - 0.9) / 0.1, 1) : 0;
  const prof = -1 + rise + 0.28 * lip - drop;
  // The tail thins as it trails off out of sight.
  const tail = 1 - 0.35 * Math.min(Math.max((u - (WORM.length - 40)) / 40, 0), 1);
  return R * (1 + 0.06 * prof) * tail;
}
