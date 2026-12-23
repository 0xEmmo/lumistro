import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, smoothstep, type Shared } from "./common";

const SAMPLES = 1000;

/** A path through the sand for one breach, with its frames and the points where it surfaces. */
export type WormRun = {
  points: Float32Array;
  tangents: Float32Array;
  normals: Float32Array;
  binormals: Float32Array;
  length: number;
  uEmerge: number;
  uDive: number;
  uApex: number;
  radius: number;
  bodyLength: number;
  speed: number;
};

export function buildRun(
  control: THREE.Vector3[],
  radius: number,
  bodyLength: number,
  speed: number,
  ground: (x: number, z: number) => number,
): WormRun {
  const curve = new THREE.CatmullRomCurve3(control, false, "centripetal");
  curve.arcLengthDivisions = 1200;
  const pts = curve.getSpacedPoints(SAMPLES - 1);
  const length = curve.getLength();
  const points = new Float32Array(SAMPLES * 3);
  const tangents = new Float32Array(SAMPLES * 3);
  const normals = new Float32Array(SAMPLES * 3);
  const binormals = new Float32Array(SAMPLES * 3);
  pts.forEach((p, i) => p.toArray(points, i * 3));

  const T: THREE.Vector3[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const a = pts[Math.max(i - 1, 0)];
    const b = pts[Math.min(i + 1, SAMPLES - 1)];
    T.push(b.clone().sub(a).normalize());
  }
  // Rotation-minimising frames (double reflection), so the body never twists.
  const N: THREE.Vector3[] = [];
  const ref = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  N.push(ref.clone().sub(T[0].clone().multiplyScalar(ref.dot(T[0]))).normalize());
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const rL = new THREE.Vector3();
  const tL = new THREE.Vector3();
  for (let i = 0; i < SAMPLES - 1; i++) {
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
  for (let i = 0; i < SAMPLES; i++) {
    T[i].toArray(tangents, i * 3);
    N[i].toArray(normals, i * 3);
    new THREE.Vector3().crossVectors(T[i], N[i]).toArray(binormals, i * 3);
  }

  let uEmerge = length * 0.3;
  let uDive = length * 0.7;
  let uApex = length * 0.5;
  let above = false;
  let best = -Infinity;
  let foundEmerge = false;
  for (let i = 0; i < SAMPLES; i++) {
    const p = pts[i];
    const d = p.y - ground(p.x, p.z);
    const u = (i / (SAMPLES - 1)) * length;
    if (!above && d > 0) {
      above = true;
      if (!foundEmerge) {
        uEmerge = u;
        foundEmerge = true;
      }
    } else if (above && d < 0 && foundEmerge) {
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

const VERT = /* glsl */ `
attribute float aS;
varying vec3 vWorld;
varying vec3 vN;
varying float vS;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vS = aS;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform float uSegCount;
uniform float uFogScale;
uniform float uIsPetal;
uniform vec3 uSkin;
uniform vec3 uSkinLight;
uniform vec3 uSandDust;
uniform vec3 uFlesh;
varying vec3 vWorld;
varying vec3 vN;
varying float vS;
varying vec2 vUv;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  vec3 N = normalize(vN);
  bool inside = !gl_FrontFacing;
  if (inside) N = -N;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = uSunDir;
  float seg = fract(vS * uSegCount);
  float plate = smoothstep(0.0, 0.07, seg) * smoothstep(1.0, 0.9, seg);
  float grain = vnoise(vec2(vUv.x * 70.0, vS * uSegCount * 7.0));
  float wrinkle = vnoise(vec2(vUv.x * 24.0, vS * uSegCount * 1.6) + 4.0);
  vec3 skin = mix(uSkin, uSkinLight, plate * (0.5 + 0.5 * wrinkle));
  skin *= 0.72 + 0.42 * grain;
  // Sand settles on the upper surfaces and packs into the creases between plates.
  float dusty = smoothstep(0.35, 0.95, N.y + 0.35 * (vnoise(vWorld.xz * 0.22) - 0.5));
  skin = mix(skin, uSandDust, dusty * 0.5 + (1.0 - plate) * 0.12);
  float crease = mix(0.38, 1.0, plate);
  float ndl = max(dot(N, L), 0.0);
  vec3 col = skin * crease * (uSunCol * ndl * 0.9 + uSkyAmb * (0.6 + 0.4 * N.y) * 1.15 + uBounce * 0.55 * (0.5 - 0.5 * N.y));
  // Backlit: a hot, thin rim where the low sun grazes the silhouette.
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float back = pow(max(dot(-V, L), 0.0), 3.0);
  col += uSunCol * fres * (0.02 + 0.6 * back) * crease;
  if (inside) {
    float deep = uIsPetal > 0.5 ? 1.0 : smoothstep(0.88, 1.0, vS);
    vec3 flesh = uFlesh * (0.12 + 0.88 * deep) * (0.8 + 0.4 * grain);
    col = flesh * (uSunCol * ndl * 0.35 * deep + uSkyAmb * 1.2 + 0.03);
  }
  vec3 fogC = hazeColor(-V);
  col = mix(col, fogC, clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const TOOTH_FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform float uFogScale;
varying vec3 vWorld;
varying vec3 vN;
varying float vDepth;
${SKY_GLSL}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float ndl = max(dot(N, uSunDir), 0.0);
  // Rings further down the throat sit in shadow.
  float deep = smoothstep(0.0, 0.9, vDepth);
  vec3 bone = vec3(0.74, 0.66, 0.54);
  vec3 col = bone * (uSunCol * ndl * 0.35 + uSkyAmb * 1.15 + 0.02) * mix(1.0, 0.28, deep);
  col += vec3(1.0, 0.8, 0.6) * pow(1.0 - max(dot(N, V), 0.0), 4.0) * 0.12 * (1.0 - deep);
  col = mix(col, hazeColor(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const TOOTH_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
varying float vDepth;
void main() {
  vDepth = -instanceMatrix[3].z;
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(m) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

type Petal = { geo: THREE.BufferGeometry; center: number; mesh: THREE.Mesh };

/** The sandworm: a segmented body that follows its path, a three-petal mouth and rings of teeth. */
export class Worm {
  readonly group = new THREE.Group();
  readonly NR: number;
  readonly NA: number;
  readonly spine: Float32Array;
  readonly ringRadius: Float32Array;
  run: WormRun | null = null;
  headU = 0;
  open = 0;
  active = false;

  private bodyGeo: THREE.BufferGeometry;
  private bodyMat: THREE.ShaderMaterial;
  private petalMat: THREE.ShaderMaterial;
  private toothMat: THREE.ShaderMaterial;
  private toothGeo: THREE.ConeGeometry;
  private teeth: THREE.InstancedMesh;
  private head = new THREE.Group();
  private petals: Petal[] = [];
  readonly pos: Float32Array;
  readonly nrm: Float32Array;
  private readonly PU = 10;
  private readonly PV = 12;
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private m4 = new THREE.Matrix4();

  constructor(shared: Shared, rings: number, segs: number) {
    this.NR = rings;
    this.NA = segs;
    const NR = rings;
    const NA = segs;
    const count = NR * (NA + 1);
    this.pos = new Float32Array(count * 3);
    this.nrm = new Float32Array(count * 3);
    this.spine = new Float32Array(NR * 3);
    this.ringRadius = new Float32Array(NR);
    const sAttr = new Float32Array(count);
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j <= NA; j++) {
        const idx = i * (NA + 1) + j;
        sAttr[idx] = i / (NR - 1);
        uv[idx * 2] = j / NA;
        uv[idx * 2 + 1] = i / (NR - 1);
      }
    }
    const index: number[] = [];
    for (let i = 0; i < NR - 1; i++) {
      for (let j = 0; j < NA; j++) {
        const a = i * (NA + 1) + j;
        const b = a + 1;
        const c = a + NA + 1;
        const d = c + 1;
        index.push(a, b, c, b, d, c);
      }
    }
    this.bodyGeo = new THREE.BufferGeometry();
    this.bodyGeo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.bodyGeo.setAttribute("normal", new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    this.bodyGeo.setAttribute("aS", new THREE.BufferAttribute(sAttr, 1));
    this.bodyGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    this.bodyGeo.setIndex(index);

    const skin = {
      uSegCount: { value: 38 },
      uFogScale: { value: 1 },
      uSkin: { value: new THREE.Color("#46372d") },
      uSkinLight: { value: new THREE.Color("#7a614e") },
      uSandDust: { value: new THREE.Color("#b88b5f") },
      uFlesh: { value: new THREE.Color("#5a2a1c") },
    };
    this.bodyMat = new THREE.ShaderMaterial({
      uniforms: { ...shared, ...skin, uIsPetal: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
    });
    this.petalMat = new THREE.ShaderMaterial({
      uniforms: { ...shared, ...skin, uIsPetal: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
    });
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    body.frustumCulled = false;
    this.group.add(body);

    this.head.matrixAutoUpdate = false;
    this.group.add(this.head);

    for (let k = 0; k < 3; k++) {
      const geo = new THREE.BufferGeometry();
      const n = (this.PU + 1) * (this.PV + 1);
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const s = new Float32Array(n).fill(1);
      const puv = new Float32Array(n * 2);
      const idx: number[] = [];
      for (let i = 0; i <= this.PU; i++) {
        for (let j = 0; j <= this.PV; j++) {
          const o = i * (this.PV + 1) + j;
          puv[o * 2] = k / 3 + j / this.PV / 3;
          puv[o * 2 + 1] = i / this.PU;
          if (i < this.PU && j < this.PV) {
            const a = o;
            const b = o + 1;
            const c = o + this.PV + 1;
            const d = c + 1;
            idx.push(a, b, c, b, d, c);
          }
        }
      }
      geo.setAttribute("aS", new THREE.BufferAttribute(s, 1));
      geo.setAttribute("uv", new THREE.BufferAttribute(puv, 2));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, this.petalMat);
      mesh.frustumCulled = false;
      this.head.add(mesh);
      this.petals.push({ geo, center: (k / 3) * Math.PI * 2 + Math.PI / 6, mesh });
    }

    // Rings of teeth inside the mouth, built for a unit radius; the head group carries the scale.
    this.toothGeo = new THREE.ConeGeometry(1, 1, 5, 1);
    this.toothGeo.translate(0, 0.5, 0);
    this.toothMat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uFogScale: skin.uFogScale },
      vertexShader: TOOTH_VERT,
      fragmentShader: TOOTH_FRAG,
      side: THREE.DoubleSide,
    });
    const toothRings: { r: number; z: number; n: number; len: number }[] = [];
    for (let k = 0; k < 5; k++) toothRings.push({ r: 0.9 - 0.07 * k, z: -0.06 - 0.2 * k, n: 46 - 6 * k, len: 0.34 - 0.035 * k });
    const total = toothRings.reduce((a, r) => a + r.n, 0);
    this.teeth = new THREE.InstancedMesh(this.toothGeo, this.toothMat, total);
    this.teeth.frustumCulled = false;
    let t = 0;
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    toothRings.forEach((ring, k) => {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + k * 0.37;
        p.set(Math.cos(a) * ring.r, Math.sin(a) * ring.r, ring.z);
        dir.set(-Math.cos(a) * 0.82, -Math.sin(a) * 0.82, 0.5 - 0.08 * k).normalize();
        q.setFromUnitVectors(up, dir);
        const len = ring.len * (0.8 + 0.4 * ((i * 7919) % 13) / 13);
        scale.set(0.042, len, 0.042);
        m.compose(p, q, scale);
        this.teeth.setMatrixAt(t++, m);
      }
    });
    this.teeth.instanceMatrix.needsUpdate = true;
    this.head.add(this.teeth);
    this.group.visible = false;
  }

  setFogScale(v: number) {
    (this.bodyMat.uniforms.uFogScale as THREE.IUniform<number>).value = v;
  }

  start(run: WormRun, headU: number) {
    this.run = run;
    this.headU = headU;
    this.active = true;
    this.group.visible = true;
    (this.bodyMat.uniforms.uSegCount as THREE.IUniform<number>).value = run.bodyLength / (run.radius * 0.5);
    (this.petalMat.uniforms.uSegCount as THREE.IUniform<number>).value = run.bodyLength / (run.radius * 0.5);
  }

  stop() {
    this.active = false;
    this.run = null;
    this.group.visible = false;
  }

  /** Speed eases up as it breaks the surface and slows over the top of the arc. */
  speedAt(u: number) {
    const run = this.run;
    if (!run) return 0;
    const R = run.radius;
    const burst = Math.exp(-Math.pow((u - run.uEmerge - R) / (3.5 * R), 2));
    const crest = Math.exp(-Math.pow((u - run.uApex) / (4 * R), 2));
    return run.speed * (1 + 0.55 * burst - 0.3 * crest);
  }

  advance(dt: number) {
    if (!this.run) return;
    this.headU += this.speedAt(this.headU) * dt;
  }

  private frameAt(u: number, P: THREE.Vector3, N: THREE.Vector3, B: THREE.Vector3, T: THREE.Vector3) {
    const run = this.run!;
    const f = (u / run.length) * (SAMPLES - 1);
    if (f <= 0 || f >= SAMPLES - 1) {
      const i = f <= 0 ? 0 : SAMPLES - 1;
      const extra = f <= 0 ? u : u - run.length;
      T.fromArray(run.tangents, i * 3);
      P.fromArray(run.points, i * 3).addScaledVector(T, extra);
      N.fromArray(run.normals, i * 3);
      B.fromArray(run.binormals, i * 3);
      return;
    }
    const i0 = Math.floor(f);
    const t = f - i0;
    const o0 = i0 * 3;
    const o1 = o0 + 3;
    const lerp3 = (arr: Float32Array, out: THREE.Vector3) =>
      out.set(arr[o0] + (arr[o1] - arr[o0]) * t, arr[o0 + 1] + (arr[o1 + 1] - arr[o0 + 1]) * t, arr[o0 + 2] + (arr[o1 + 2] - arr[o0 + 2]) * t);
    lerp3(run.points, P);
    lerp3(run.tangents, T).normalize();
    lerp3(run.normals, N).normalize();
    lerp3(run.binormals, B).normalize();
  }

  private radius(s: number, theta: number, segCount: number) {
    const R = this.run!.radius;
    const taper = smoothstep(0, 0.3, s);
    let r = R * (0.14 + 0.86 * taper);
    r *= 1 - 0.06 * smoothstep(0.94, 1, s);
    const seg = (s * segCount) % 1;
    const plate = smoothstep(0, 0.14, seg) * smoothstep(1, 0.8, seg);
    r *= 0.955 + 0.045 * plate + 0.012 * Math.sin(Math.PI * seg);
    r *= 1 + 0.02 * Math.sin(theta * 13 + s * 11);
    return r;
  }

  /** Rebuild the body and mouth for the current head position. */
  update() {
    const run = this.run;
    if (!run) return;
    const { NR, NA } = this;
    const P = new THREE.Vector3();
    const N = new THREE.Vector3();
    const B = new THREE.Vector3();
    const T = new THREE.Vector3();
    const segCount = run.bodyLength / (run.radius * 0.5);
    const pos = this.pos;
    for (let i = 0; i < NR; i++) {
      const s = i / (NR - 1);
      const a = this.headU - run.bodyLength * (1 - s);
      this.frameAt(a, P, N, B, T);
      this.spine[i * 3] = P.x;
      this.spine[i * 3 + 1] = P.y;
      this.spine[i * 3 + 2] = P.z;
      this.ringRadius[i] = this.radius(s, 0, segCount);
      for (let j = 0; j <= NA; j++) {
        const th = (j / NA) * Math.PI * 2;
        const r = this.radius(s, th, segCount);
        const c = Math.cos(th) * r;
        const sn = Math.sin(th) * r;
        const o = (i * (NA + 1) + j) * 3;
        pos[o] = P.x + N.x * c + B.x * sn;
        pos[o + 1] = P.y + N.y * c + B.y * sn;
        pos[o + 2] = P.z + N.z * c + B.z * sn;
      }
    }
    // Normals from the grid, wrapping around the ring so there is no seam.
    const nrm = this.nrm;
    const ax = new THREE.Vector3();
    const az = new THREE.Vector3();
    for (let i = 0; i < NR; i++) {
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, NR - 1);
      for (let j = 0; j < NA; j++) {
        const j0 = (j - 1 + NA) % NA;
        const j1 = (j + 1) % NA;
        const a = (i * (NA + 1) + j1) * 3;
        const b = (i * (NA + 1) + j0) * 3;
        const c = (i1 * (NA + 1) + j) * 3;
        const d = (i0 * (NA + 1) + j) * 3;
        ax.set(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
        az.set(pos[c] - pos[d], pos[c + 1] - pos[d + 1], pos[c + 2] - pos[d + 2]);
        ax.cross(az).normalize();
        const o = (i * (NA + 1) + j) * 3;
        nrm[o] = ax.x;
        nrm[o + 1] = ax.y;
        nrm[o + 2] = ax.z;
        if (j === 0) {
          const e = (i * (NA + 1) + NA) * 3;
          nrm[e] = ax.x;
          nrm[e + 1] = ax.y;
          nrm[e + 2] = ax.z;
        }
      }
    }
    this.bodyGeo.attributes.position.needsUpdate = true;
    this.bodyGeo.attributes.normal.needsUpdate = true;

    // Head frame: the mouth sits on the last ring.
    this.frameAt(this.headU, P, N, B, T);
    const Rh = this.radius(1, 0, segCount);
    this.m4.makeBasis(N, B, T).scale(this.v.set(Rh, Rh, Rh)).setPosition(P);
    this.head.matrix.copy(this.m4);
    this.head.matrixWorldNeedsUpdate = true;

    const R = run.radius;
    const e = run.uEmerge;
    const shut = Math.max(run.uApex, e + 5 * R);
    this.open = smoothstep(e - 0.6 * R, e + 2.2 * R, this.headU) * (1 - smoothstep(shut + 0.5 * R, shut + 4.5 * R, this.headU));
    this.updatePetals(this.open);
  }

  private updatePetals(open: number) {
    const Lp = 1.45;
    const span = (Math.PI * 2) / 3 - 0.08;
    const alpha = open * 1.95;
    const axis = new THREE.Vector3();
    const hinge = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (const petal of this.petals) {
      const c = petal.center;
      axis.set(-Math.sin(c), Math.cos(c), 0);
      hinge.set(Math.cos(c), Math.sin(c), 0);
      this.q.setFromAxisAngle(axis, alpha);
      const arr = petal.geo.attributes.position.array as Float32Array;
      for (let i = 0; i <= this.PU; i++) {
        const u = i / this.PU;
        for (let j = 0; j <= this.PV; j++) {
          const v = -1 + (2 * j) / this.PV;
          const taper = 1 - 0.3 * u + (0.3 * u - 0.78 * Math.pow(u, 1.4)) * open;
          const th = c + v * (span / 2) * taper;
          // Shut, the petals close into a blunt cap; open, they peel back long and wide.
          const rShut = 1 - 0.82 * Math.pow(u, 2.4) + 0.06 * Math.sin(Math.PI * u);
          const rOpen = 1 - 0.25 * Math.pow(u, 1.7);
          const r = rShut + (rOpen - rShut) * open;
          const edge = 1 - Math.abs(v);
          const z = (0.8 + (Lp * 0.85 - 0.8) * open) * u + 0.05 * edge * u;
          p.set(Math.cos(th) * r, Math.sin(th) * r, z).sub(hinge).applyQuaternion(this.q).add(hinge);
          const o = (i * (this.PV + 1) + j) * 3;
          arr[o] = p.x;
          arr[o + 1] = p.y;
          arr[o + 2] = p.z;
        }
      }
      petal.geo.attributes.position.needsUpdate = true;
      petal.geo.computeVertexNormals();
    }
    this.teeth.visible = open > 0.02;
  }

  dispose() {
    this.bodyGeo.dispose();
    this.bodyMat.dispose();
    this.petalMat.dispose();
    this.toothMat.dispose();
    this.toothGeo.dispose();
    this.teeth.dispose();
    for (const p of this.petals) p.geo.dispose();
  }
}
