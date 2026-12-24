import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { DUNE_GLSL, NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import type { StampKind } from "../../core/ground";
import type { ProjectInfo } from "../../core/types";
import { carveMap, numeral, outcomePlate, type FaceLayout } from "./carve";
import { fbm3, seeded, vnoise3 } from "./noise";

/*
 * A project monolith (#1): an eroded sandstone slab that rises out of the dune caked in sand. The sand slides off
 * top-down to reveal the project's screenshot inlaid in a polished panel, a carved frame, a numeral and the project's
 * name cut deep in wide capitals. Spice glints in the stone. In spice vision its outcomes float above it.
 */

/** The featured slab, in world units (ring stones use it at a smaller scale). Front face is +Z. */
export const SLAB = {
  w: 74,
  h: 98,
  d: 13,
  /** Height of the foot that stays below the sand. */
  foot: 14,
} as const;

export const FACE: FaceLayout = {
  w: SLAB.w,
  h: SLAB.h,
  panel: { x0: 9, y0: 34, x1: 65, y1: 69 },
  nameY: 24.5,
  nameH: 5.4,
  numeralY: 74.5,
};

const SAND_GRAIN = 0;
const SAND_DUST = 1;
const SAND_CLUMP = 2;

export interface StoneDeps {
  atmosphere: AtmosphereUniforms;
  ground: (x: number, z: number) => number;
  emit: (t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, drag: number, alpha?: number) => void;
  stamp: (kind: StampKind, x: number, z: number, radius: number, strength: number, angle: number) => boolean;
  texture: (url: string, onLoad: (t: THREE.Texture) => void) => THREE.Texture;
  release: (url: string) => void;
}

/* ------------------------------------------------------------------ geometry */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Build an eroded slab: a subdivided box with merged vertices, rounded edges, a broken crown, wind-cut strata, pitting
 * and a flared foot. The screenshot panel stays flat. Attributes: aRest (the box position before erosion, for face
 * mapping and strata) and aDisp (erosion depth, for cavity shading).
 */
export function buildSlab(seed: number, seg: readonly [number, number, number]): THREE.BufferGeometry {
  const { w, h, d } = SLAB;
  const hw = w / 2;
  const hd = d / 2;
  const box = new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]);
  box.translate(0, h / 2, 0);
  box.deleteAttribute("normal");
  box.deleteAttribute("uv");
  const geo = mergeVertices(box, 1e-3);
  box.dispose();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const n = pos.count;
  const rest = new Float32Array(n * 3);
  const disp = new Float32Array(n);
  const rnd = seeded(seed * 7919 + 13);
  // The crown: a broken top edge, lower toward one shoulder, with a few bites out of it.
  const crownTilt = (rnd() - 0.5) * 7;
  const bites = [0, 1, 2].map(() => ({ x: (rnd() - 0.5) * w * 0.9, depth: 2 + rnd() * 6, width: 4 + rnd() * 9 }));
  const crown = (x: number) => {
    let drop = 3 + crownTilt * (x / hw) + 4.5 * fbm3(x * 0.05, 0, 0, seed + 5);
    for (const b of bites) drop += b.depth * Math.exp(-Math.pow((x - b.x) / b.width, 2));
    return Math.max(drop, 0.5);
  };
  const { panel } = FACE;
  const p0x = panel.x0 - hw - 3.2;
  const p1x = panel.x1 - hw + 3.2;
  const p0y = panel.y0 - 3.2;
  const p1y = panel.y1 + 3.2;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    rest[i * 3] = x;
    rest[i * 3 + 1] = y;
    rest[i * 3 + 2] = z;
    // Compress the top band so the top follows the broken crown.
    const band = 16;
    if (y > h - band) y = h - band + (y - (h - band)) * ((band - crown(x)) / band);
    // Rounded edges, the radius wandering along the stone.
    const r = Math.min(hd - 0.4, 2.2 + 1.2 * vnoise3(x * 0.06, y * 0.06, z * 0.06, seed + 1));
    const top = h - crown(x);
    const ix = clamp(x, -hw + r, hw - r);
    const iy = clamp(y, r, top - r);
    const iz = clamp(z, -hd + r, hd - r);
    let nx = x - ix;
    let ny = y - iy;
    let nz = z - iz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    let px = ix + nx * r;
    let py = iy + ny * r;
    let pz = iz + nz * r;
    if (nl < 1e-4) {
      px = x;
      py = y;
      pz = z;
    }
    // Erosion along the rounded normal.
    let e = (fbm3(px * 0.045, py * 0.045, pz * 0.045, seed + 2) - 0.5) * 2.1;
    e += (fbm3(px * 0.17, py * 0.17, pz * 0.17, seed + 3) - 0.5) * 1.1;
    e += (vnoise3(px * 0.6, py * 0.6, pz * 0.6, seed + 4) - 0.5) * 0.35;
    // Strata: soft layers cut back into grooves by the wind.
    const layer = py * 0.43 + (vnoise3(px * 0.03, 0.5, pz * 0.03, seed + 6) - 0.5) * 2.4;
    const groove = Math.pow(0.5 + 0.5 * Math.sin(layer), 9);
    e -= groove * (0.5 + 1.3 * vnoise3(px * 0.07, py * 0.02, pz * 0.07, seed + 7));
    // Edges and corners weather more than the flat faces.
    const edge = 1 - Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
    e *= 1 + edge * 1.3;
    // The panel field on the front face stays flat (cut and polished).
    const front = sstep(hd - 0.8, hd - 0.05, z);
    const inPanel = front * sstep(p0x - 1.5, p0x, x) * sstep(p1x + 1.5, p1x, x) * sstep(p0y - 1.5, p0y, y) * sstep(p1y + 1.5, p1y, y);
    e *= 1 - 0.96 * inPanel;
    // Never cut through the slab.
    e = Math.max(e, -hd * 0.45);
    px += nx * e;
    py += ny * e;
    pz += nz * e;
    // A flared foot and a slight taper.
    const flare = 1 + 0.085 * (1 - sstep(0, h * 0.32, py)) - 0.05 * (py / h);
    px *= flare;
    pz *= 1 + (flare - 1) * 0.6;
    pos.setXYZ(i, px, py, pz);
    disp[i] = e;
  }
  geo.setAttribute("aRest", new THREE.BufferAttribute(rest, 3));
  geo.setAttribute("aDisp", new THREE.BufferAttribute(disp, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/* ------------------------------------------------------------------ shaders */

const STONE_VERT = /* glsl */ `
attribute vec3 aRest;
attribute float aDisp;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vRest;
varying float vDisp;
varying float vAbove;
${NOISE_GLSL}
${DUNE_GLSL}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vRest = aRest;
  vDisp = aDisp;
  float sh = 0.0;
  vAbove = wp.y - duneHeight(wp.xz, false, sh);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const STONE_FRAG = /* glsl */ `
uniform sampler2D uShot;
uniform float uShotOn;
uniform float uBlank;
uniform sampler2D uCarve;
uniform vec2 uCarveTexel;
uniform float uReveal;
uniform float uHover;
uniform float uInlayGlow;
uniform vec4 uDims;
uniform vec4 uPanel;
uniform float uSeed;
uniform float uScale;
uniform vec3 uFront;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vRest;
varying float vDisp;
varying float vAbove;
${NOISE_GLSL}
${SKY_GLSL}

void main() {
  vec3 N = normalize(vNormal);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = uSunDir;
  float w = uDims.x;
  float h = uDims.y;
  float d = uDims.z;
  vec2 face = vec2(vRest.x + w * 0.5, vRest.y);
  vec2 fuv = face / vec2(w, h);
  float front = smoothstep(d * 0.5 - 0.7, d * 0.5 - 0.06, vRest.z);
  vec3 sandCol = vec3(0.6, 0.25, 0.07);

  // Banded sandstone: ochre and pale layers, a dark iron seam, grit.
  float y = vRest.y;
  float wob = vnoise(vec2(vRest.x * 0.05 + vRest.z * 0.05 + uSeed, y * 0.06));
  float layer = y * 0.43 + (wob - 0.5) * 2.4;
  vec3 cA = vec3(0.13, 0.072, 0.045);
  vec3 cB = vec3(0.22, 0.135, 0.085);
  vec3 cC = vec3(0.065, 0.034, 0.02);
  vec3 alb = mix(cA, cB, smoothstep(0.25, 0.75, fbm2(vec2(vRest.x * 0.04 + vRest.z * 0.07, y * 0.16) + uSeed)));
  alb = mix(alb, cC, smoothstep(0.8, 0.97, 0.5 + 0.5 * sin(layer * 0.5 + 1.3)) * 0.7);
  alb = mix(alb, cB * 1.08, pow(0.5 + 0.5 * sin(layer), 9.0) * 0.35);
  // Desert varnish: dark streaks running down from the crown.
  float streak = smoothstep(0.58, 0.86, vnoise(vec2((vRest.x + vRest.z) * 0.32 + uSeed * 3.0, y * 0.012)));
  alb *= 1.0 - 0.28 * streak * smoothstep(h * 0.3, h, y);
  alb *= 0.82 + 0.36 * vnoise(vRest.xy * 2.9 + vRest.zx * 1.7);
  float ao = clamp(1.0 + vDisp * 0.24, 0.45, 1.0);

  // Cuts in the front face: the carve map's slope tilts the normal into lit and shadowed bevels.
  float carve = 0.0;
  if (front > 0.001) {
    float c0 = texture2D(uCarve, fuv).r;
    float cx = texture2D(uCarve, fuv + vec2(uCarveTexel.x, 0.0)).r - texture2D(uCarve, fuv - vec2(uCarveTexel.x, 0.0)).r;
    float cy = texture2D(uCarve, fuv + vec2(0.0, uCarveTexel.y)).r - texture2D(uCarve, fuv - vec2(0.0, uCarveTexel.y)).r;
    carve = c0 * front;
    N = normalize(N + (uRight * cx + uUp * cy) * 2.4 * front);
  }
  // Sand lodges in the cuts, settles on every ledge and banks against the foot.
  alb = mix(alb, sandCol * 0.8, carve * 0.5);
  ao *= 1.0 - carve * 0.4;
  alb = mix(alb, sandCol, smoothstep(0.72, 0.95, N.y) * 0.7);
  float bank = smoothstep(4.5 * uScale, 0.0, vAbove + (vnoise(vWorld.xz * 0.35) - 0.5) * 1.8 * uScale);
  alb = mix(alb, sandCol * 0.92, bank);

  // The screenshot, inlaid in a polished field.
  vec2 puv = (face - uPanel.xy) / (uPanel.zw - uPanel.xy);
  float inPanel = front * step(0.0, puv.x) * step(puv.x, 1.0) * step(0.0, puv.y) * step(puv.y, 1.0) * (1.0 - uBlank);
  vec3 emis = vec3(0.0);
  float gloss = 0.0;
  if (inPanel > 0.5) {
    vec3 img = uShotOn > 0.5 ? texture2D(uShot, puv).rgb : vec3(0.05, 0.035, 0.028);
    float edge = min(min(puv.x, 1.0 - puv.x), min(puv.y, 1.0 - puv.y));
    float worn = smoothstep(0.0, 0.045, edge);
    float scratch = smoothstep(0.86, 1.0, vnoise(vec2(puv.x * 2.0 + puv.y * 38.0, puv.y * 3.0) + uSeed)) * 0.3;
    float pits = smoothstep(0.93, 1.0, vnoise(puv * vec2(220.0, 140.0) + uSeed)) * 0.5;
    float grime = mix(0.5, 1.0, worn) * (1.0 - scratch) * (1.0 - pits);
    float drift = smoothstep(0.1, 0.0, puv.y + (vnoise(vec2(puv.x * 13.0, uSeed)) - 0.5) * 0.07);
    alb = mix(img * 0.16 * grime, sandCol, drift * 0.9);
    emis = img * grime * (1.0 - drift) * uInlayGlow;
    gloss = (1.0 - drift) * worn;
    ao = 1.0;
    N = normalize(mix(N, uFront, 0.9));
  }

  // Still caked in sand: it slides off from the top down as the stone reveals.
  float thr = (1.0 - fuv.y) * 1.06 + (fbm2(vec2((vRest.x + vRest.z) * 0.11, vRest.y * 0.045) + uSeed * 1.7) - 0.5) * 0.34;
  float covered = smoothstep(uReveal - 0.035, uReveal + 0.035, thr);
  float lip = exp(-pow((thr - uReveal) / 0.025, 2.0));
  vec3 caked = sandCol * (0.86 + 0.24 * vnoise(vWorld.xz * 1.3 + vWorld.y * 0.7));
  alb = mix(alb, caked, covered);
  alb *= 1.0 - lip * 0.35;
  emis *= 1.0 - covered;
  gloss *= 1.0 - covered;
  carve *= 1.0 - covered;

  // Light: a low sun with wrap, sky fill from above, warm bounce from the dunes below.
  float ndl = max(dot(N, L), 0.0);
  float wrap = max((dot(N, L) + 0.3) / 1.3, 0.0);
  vec3 amb = mix(uBounce * 1.15, uSkyAmb * 1.3, 0.5 + 0.5 * N.y);
  vec3 col = alb * (uSunCol * mix(ndl, wrap, 0.25) * 0.62 + amb) * ao;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += uSunCol * fres * pow(max(dot(-V, L), 0.0), 3.0) * 0.4;
  col += skyColor(reflect(-V, N)) * (0.04 + fres * 0.4) * gloss;
  col += emis;

  // Spice glints: flecks in the stone that catch the light and twinkle.
  vec3 cellP = vRest * 2.4;
  vec3 cell = floor(cellP);
  float hs = hash12(cell.xy + cell.z * 17.31 + uSeed);
  if (hs > 0.982 && inPanel < 0.5) {
    vec3 f = fract(cellP) - 0.5;
    float dotm = smoothstep(0.2, 0.04, length(f));
    float tw = 0.45 + 0.55 * sin(uTime * (1.5 + hs * 7.0) + hs * 50.0);
    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 6.0);
    col += vec3(1.0, 0.5, 0.14) * dotm * tw * (0.5 + 3.0 * spec) * (1.0 - covered) * 1.8 * (1.0 - smoothstep(90.0, 300.0, dist));
  }
  // Hover fills the cuts with spice light; spice vision makes them burn blue.
  col += vec3(1.0, 0.45, 0.12) * carve * uHover * 3.2;
  col += vec3(0.3, 0.62, 1.0) * carve * uTrance * 1.8;

  col = mix(col, hazeFog(-V), fogFactor(dist));
  gl_FragColor = vec4(col, 1.0);
}
`;

const PLATE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PLATE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
uniform float uTime;
uniform float uFogDensity;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float scan = 0.88 + 0.12 * sin(vUv.y * 260.0 - uTime * 6.0);
  float flick = 0.94 + 0.06 * sin(uTime * 17.0 + vUv.x * 3.0);
  float dist = length(cameraPosition - vWorld);
  float fog = exp(-pow(dist * uFogDensity, 1.25));
  gl_FragColor = vec4(t.rgb * uOpacity * scan * flick * 2.6 * fog, 1.0);
}
`;

/* ------------------------------------------------------------------ monolith */

export interface MonolithOptions {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  seed: number;
  /** Position along the ride (1-based in the numeral). */
  order: number;
  /** Quality-scaled segments for the slab. */
  seg: readonly [number, number, number];
}

/** The stone's material (one program for every stone). */
function stoneMaterial(deps: StoneDeps, shot: THREE.Texture, carve: THREE.Texture, cw: number, ch: number, blank: boolean, seed: number, scale: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...deps.atmosphere,
      uShot: { value: shot },
      uShotOn: { value: 0 },
      uBlank: { value: blank ? 1 : 0 },
      uCarve: { value: carve },
      uCarveTexel: { value: new THREE.Vector2(1.6 / cw, 1.6 / ch) },
      uReveal: { value: 0 },
      uHover: { value: 0 },
      uInlayGlow: { value: 0.95 },
      uDims: { value: new THREE.Vector4(SLAB.w, SLAB.h, SLAB.d, SLAB.foot) },
      uPanel: { value: new THREE.Vector4(FACE.panel.x0, FACE.panel.y0, FACE.panel.x1, FACE.panel.y1) },
      uSeed: { value: (seed % 97) * 0.731 },
      uScale: { value: scale },
      uFront: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
    },
    vertexShader: STONE_VERT,
    fragmentShader: STONE_FRAG,
  });
}

/** The outcome plate's material: additive, scan-lined, fogged. */
function plateMaterial(deps: StoneDeps, map: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uOpacity: { value: 0 }, uTime: deps.atmosphere.uTime, uFogDensity: deps.atmosphere.uFogDensity },
    vertexShader: PLATE_VERT,
    fragmentShader: PLATE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
}

/**
 * Hidden meshes carrying the stone and plate programs, added to the scene in init so the orchestrator's shader
 * warm-up compiles them before the first stone is built mid-ride.
 */
export function createPrimers(deps: StoneDeps, blank: THREE.Texture) {
  const group = new THREE.Group();
  group.name = "monolith-primers";
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const stone = stoneMaterial(deps, blank, blank, 1, 1, false, 1, 1);
  const plate = plateMaterial(deps, blank);
  const a = new THREE.Mesh(geo, stone);
  const b = new THREE.Mesh(geo, plate);
  a.visible = false;
  b.visible = false;
  a.frustumCulled = false;
  b.frustumCulled = false;
  group.add(a, b);
  return {
    group,
    dispose() {
      group.removeFromParent();
      geo.dispose();
      stone.dispose();
      plate.dispose();
    },
  };
}

const tmpV = new THREE.Vector3();
const tmpO = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
/** The slab's hit box in local units (the foot below the sand is left out). */
const BOX_LO = [-SLAB.w / 2, 0, -SLAB.d / 2] as const;
const BOX_HI = [SLAB.w / 2, SLAB.h - 4, SLAB.d / 2] as const;

export class Monolith {
  readonly group = new THREE.Group();
  readonly project: ProjectInfo;
  readonly opts: MonolithOptions;
  /** Rise 0 (buried) → 1 (standing), and reveal 0 (caked) → 1.25 (clean). Set every frame by the ride. */
  rise = 0;
  reveal = 0;
  built = false;
  private deps: StoneDeps;
  private mesh: THREE.Mesh | null = null;
  private mat: THREE.ShaderMaterial | null = null;
  private carveTex: THREE.CanvasTexture | null = null;
  private plate: THREE.Mesh | null = null;
  private plateMat: THREE.ShaderMaterial | null = null;
  private plateTex: THREE.CanvasTexture | null = null;
  private blank: THREE.DataTexture;
  private shotUrl: string | null = null;
  private shotHeld = false;
  private baseY = 0;
  private prevRise = 0;
  private prevReveal = 0;
  private lean: number;
  private leanAxis: number;
  private stamped = 0;
  private hover = 0;
  private plateGeo: THREE.PlaneGeometry | null = null;

  constructor(deps: StoneDeps, project: ProjectInfo, opts: MonolithOptions, blank: THREE.DataTexture) {
    this.deps = deps;
    this.project = project;
    this.opts = opts;
    this.blank = blank;
    const rnd = seeded(opts.seed * 31 + 7);
    this.lean = (rnd() - 0.5) * 0.07;
    this.leanAxis = rnd() * Math.PI * 2;
    // Stand on the lowest point under the footprint, with the foot buried.
    const s = opts.scale;
    const cy = Math.cos(opts.yaw);
    const sy = Math.sin(opts.yaw);
    let lo = Infinity;
    for (const [fx, fz] of [
      [0, 0],
      [-0.5, 0],
      [0.5, 0],
      [-0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
      [0.5, -0.5],
    ]) {
      const lx = fx * SLAB.w * s;
      const lz = fz * SLAB.d * s;
      lo = Math.min(lo, deps.ground(opts.x + lx * cy + lz * sy, opts.z - lx * sy + lz * cy));
    }
    this.baseY = lo - SLAB.foot * s + 4 * s;
    this.group.position.set(opts.x, this.baseY - SLAB.h * s, opts.z);
    this.group.rotation.set(0, opts.yaw, 0, "YXZ");
    this.group.scale.setScalar(s);
    this.group.visible = false;
  }

  /** World position of the crown's centre (valid after the rise is applied). */
  crown(out: THREE.Vector3) {
    return out.set(this.opts.x, this.group.position.y + (SLAB.h - 6) * this.opts.scale, this.opts.z);
  }

  /** Create geometry, material and textures. Costs a few milliseconds: the ride builds at most one per frame. */
  build(fonts: { display: string; body: string }, segScale = 1) {
    if (this.built) return;
    this.built = true;
    const p = this.project;
    const seg: [number, number, number] = [
      Math.max(16, Math.round(this.opts.seg[0] * segScale)),
      Math.max(20, Math.round(this.opts.seg[1] * segScale)),
      Math.max(4, Math.round(this.opts.seg[2] * segScale)),
    ];
    const geo = buildSlab(this.opts.seed, seg);
    const blank = !p.image;
    const line = [p.category.split("·")[0]?.trim(), p.year].filter(Boolean).join(" · ");
    this.carveTex = carveMap(FACE, { name: p.name, numeral: numeral(this.opts.order - 1), line, blank }, fonts, 640);
    const cw = this.carveTex.image.width as number;
    const ch = this.carveTex.image.height as number;
    this.shotUrl = p.image?.src ?? null;
    this.mat = stoneMaterial(this.deps, this.blank, this.carveTex, cw, ch, blank, this.opts.seed, this.opts.scale);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = `monolith-${p.slug}`;
    this.group.add(this.mesh);

    if (p.outcomes.length) {
      this.plateTex = outcomePlate(p.outcomes, fonts, 1024);
      this.plateMat = plateMaterial(this.deps, this.plateTex);
      this.plateGeo = new THREE.PlaneGeometry(1, 1);
      this.plate = new THREE.Mesh(this.plateGeo, this.plateMat);
      this.plate.visible = false;
      this.plate.renderOrder = 8;
      this.plate.frustumCulled = false;
    }
  }

  /** The plate lives in world space (it faces the camera, not the stone). */
  get outcomeMesh() {
    return this.plate;
  }

  /** Load or let go of the screenshot. */
  wantShot(on: boolean) {
    if (!this.mat || !this.shotUrl) return;
    if (on && !this.shotHeld) {
      this.shotHeld = true;
      const mat = this.mat;
      this.deps.texture(this.shotUrl, (t) => {
        if (!this.shotHeld || this.mat !== mat) return;
        mat.uniforms.uShot.value = t;
        mat.uniforms.uShotOn.value = 1;
      });
    } else if (!on && this.shotHeld) {
      this.shotHeld = false;
      this.mat.uniforms.uShot.value = this.blank;
      this.mat.uniforms.uShotOn.value = 0;
      this.deps.release(this.shotUrl);
    }
  }

  setHover(target: number, dt: number) {
    this.hover += (target - this.hover) * (1 - Math.exp(-dt * 10));
    if (this.mat) this.mat.uniforms.uHover.value = this.hover;
  }

  /**
   * Apply this frame's rise and reveal. Sand pours off as either advances: grains and clumps slide from the crown
   * and the reveal front, and dust boils up around the foot.
   */
  update(time: number, dt: number, particles: number) {
    const s = this.opts.scale;
    const rise = this.rise;
    const reveal = this.reveal;
    const vis = rise > 0.001;
    this.group.visible = vis;
    // Heavy stone: it shoulders up out of the sand with a slight rock, settling square at the top.
    const e = 1 - Math.pow(1 - rise, 2.2);
    const y = this.baseY - (1 - e) * (SLAB.h + 6) * s;
    this.group.position.y = y;
    const rock = (1 - rise) * rise * 0.12;
    this.group.rotation.set(
      this.lean * Math.cos(this.leanAxis) + rock * Math.sin(time * 1.7 + this.opts.seed),
      this.opts.yaw,
      this.lean * Math.sin(this.leanAxis) + rock * Math.cos(time * 1.3 + this.opts.seed),
      "YXZ",
    );
    if (this.mat) {
      this.mat.uniforms.uReveal.value = reveal;
      this.group.updateMatrixWorld();
      const m = this.group.matrixWorld;
      (this.mat.uniforms.uFront.value as THREE.Vector3).setFromMatrixColumn(m, 2).normalize();
      (this.mat.uniforms.uRight.value as THREE.Vector3).setFromMatrixColumn(m, 0).normalize();
      (this.mat.uniforms.uUp.value as THREE.Vector3).setFromMatrixColumn(m, 1).normalize();
    }
    if (!vis || dt <= 0) {
      this.prevRise = rise;
      this.prevReveal = reveal;
      return;
    }
    const dRise = rise - this.prevRise;
    const dReveal = reveal - this.prevReveal;
    this.prevRise = rise;
    this.prevReveal = reveal;
    const m = this.group.matrixWorld;
    const emit = this.deps.emit;

    // Rising: sand spills off the crown and dust boils up round the foot.
    if (dRise > 0) {
      const riseSpeed = (dRise / dt) * (SLAB.h + 6) * s;
      const n = Math.min(160, Math.round(dRise * 2600 * particles * s));
      for (let k = 0; k < n; k++) {
        const lx = (Math.random() - 0.5) * SLAB.w * 0.95;
        const lz = (Math.random() - 0.5) * SLAB.d;
        tmpV.set(lx, SLAB.h - 4 - Math.random() * 4, lz).applyMatrix4(m);
        const out = 2 + Math.random() * 5;
        tmpD.set(lx * 0.04, 0, Math.sign(lz || 1)).transformDirection(m);
        const clump = Math.random() < 0.35;
        emit(time - Math.random() * dt, tmpV.x, tmpV.y, tmpV.z, tmpD.x * out, riseSpeed * 0.6 + Math.random() * 3, tmpD.z * out, 2.2 + Math.random() * 1.6, clump ? (2 + Math.random() * 3) * s : (0.4 + Math.random() * 0.8) * s, clump ? SAND_CLUMP : SAND_GRAIN, clump ? 0.5 : 0.25);
      }
      const nd = Math.min(40, Math.round(dRise * 520 * particles * s));
      for (let k = 0; k < nd; k++) {
        const a = Math.random() * Math.PI * 2;
        const lx = Math.cos(a) * SLAB.w * 0.55;
        const lz = Math.sin(a) * SLAB.d * 1.4;
        tmpV.set(lx, SLAB.foot + 1, lz).applyMatrix4(m);
        tmpV.y = this.deps.ground(tmpV.x, tmpV.z) + 1;
        tmpD.set(Math.cos(a), 0, Math.sin(a)).transformDirection(m);
        emit(time - Math.random() * dt, tmpV.x, tmpV.y, tmpV.z, tmpD.x * 6, 3 + Math.random() * 7, tmpD.z * 6, 4 + Math.random() * 3, (10 + Math.random() * 14) * s, SAND_DUST, 0.6, 0.8);
      }
      // The dune heaves round the foot as it breaks through.
      if (this.stamped < 3 && rise > 0.08 + this.stamped * 0.3) {
        tmpV.set(0, 0, 0).applyMatrix4(m);
        if (this.deps.stamp("ring", tmpV.x, tmpV.z, SLAB.w * 0.6 * s, 0.3, 0)) this.stamped++;
        if (this.stamped === 1) this.deps.stamp("shockwave", tmpV.x, tmpV.z, SLAB.w * 0.9 * s, 0.12, 0);
      }
    } else if (rise < 0.02) {
      this.stamped = 0;
    }

    // Revealing: sheets of sand slide down the face from the front of the reveal.
    if (dReveal > 0 && reveal < 1.15) {
      const frontY = SLAB.h * (1 - Math.min(reveal, 1.06) / 1.06);
      const n = Math.min(220, Math.round(dReveal * 2400 * particles * s));
      for (let k = 0; k < n; k++) {
        const lx = (Math.random() - 0.5) * SLAB.w * 0.94;
        const side = Math.random() < 0.8 ? 1 : -1;
        tmpV.set(lx, frontY + (Math.random() - 0.5) * 6, side * (SLAB.d / 2 + 0.6)).applyMatrix4(m);
        tmpD.set(0, 0, side).transformDirection(m);
        const clump = Math.random() < 0.45;
        const push = 0.6 + Math.random() * 2.2;
        emit(time - Math.random() * dt, tmpV.x, tmpV.y, tmpV.z, tmpD.x * push, -1 - Math.random() * 2, tmpD.z * push, 2 + Math.random() * 1.8, clump ? (2.4 + Math.random() * 3.6) * s : (0.35 + Math.random() * 0.7) * s, clump ? SAND_CLUMP : SAND_GRAIN, clump ? 0.45 : 0.3, clump ? 0.75 : 1);
      }
    }
  }

  /** Float the outcomes above the crown, facing the camera, while spice vision is on. */
  updatePlate(camera: THREE.Vector3, trance: number, visible: boolean) {
    const plate = this.plate;
    if (!plate || !this.plateMat) return;
    const a = trance * (visible ? 1 : 0) * Math.min(1, this.reveal);
    plate.visible = a > 0.003;
    this.plateMat.uniforms.uOpacity.value = a;
    if (!plate.visible) return;
    const s = this.opts.scale;
    const w = SLAB.w * s;
    this.crown(tmpO);
    const bob = Math.sin(this.plateMat.uniforms.uTime.value * 0.9 + this.opts.seed) * 1.2 * s;
    plate.position.set(tmpO.x, tmpO.y + 6 * s + w * 0.21 + bob, tmpO.z);
    plate.scale.set(w, w * 0.42, 1);
    plate.rotation.set(0, Math.atan2(camera.x - plate.position.x, camera.z - plate.position.z), 0);
  }

  /** Distance along a world ray to the stone's box, or Infinity. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3): number {
    if (!this.group.visible || this.rise < 0.5) return Infinity;
    tmpM.copy(this.group.matrixWorld).invert();
    const o = tmpO.copy(origin).applyMatrix4(tmpM);
    const d = tmpD.copy(dir).transformDirection(tmpM);
    // transformDirection normalises; correct the distance by the scale.
    const s = this.opts.scale;
    let tmin = -Infinity;
    let tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      const oi = i === 0 ? o.x : i === 1 ? o.y : o.z;
      const di = i === 0 ? d.x : i === 1 ? d.y : d.z;
      const lo = BOX_LO[i];
      const hi = BOX_HI[i];
      if (Math.abs(di) < 1e-8) {
        if (oi < lo || oi > hi) return Infinity;
        continue;
      }
      const t1 = (lo - oi) / di;
      const t2 = (hi - oi) / di;
      tmin = Math.max(tmin, Math.min(t1, t2));
      tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmin > tmax) return Infinity;
    }
    if (tmax < 0) return Infinity;
    return Math.max(tmin, 0) * s;
  }

  dispose() {
    this.wantShot(false);
    this.mesh?.geometry.dispose();
    this.mat?.dispose();
    this.carveTex?.dispose();
    this.plateGeo?.dispose();
    this.plateMat?.dispose();
    this.plateTex?.dispose();
    this.plate?.removeFromParent();
    this.group.removeFromParent();
  }
}
