import * as THREE from "three";
import { duneHeight } from "../common";
import { FullScreen, FULLSCREEN_VERT } from "./fullscreen";
import type { QualityBudget } from "./types";

/*
 * The ground service.
 *
 * 1. height(x, z): the static dune surface in JS, matching the terrain vertex shader (no stamps, no worm).
 * 2. features: the worm sequence's analytic disturbances (worm-sign ridge, thumper rings, mound, two holes). They stay
 *    analytic so they work anywhere on the map at full detail, including the far Contact finale.
 * 3. The height field: a camera-following render target of stamped offsets (footprints, trenches, ridges, rings,
 *    shockwaves, craters). A wind-fill pass relaxes it back to flat. The terrain adds it to its height and normals.
 * 4. The glow field: decals (textures) laid on the dunes, re-rendered every frame while glow is on; the terrain adds
 *    it as emissive light. Spice vision writes its glowing text here.
 *
 * World ↔ field mapping (both fields): world XZ maps to texture UV by uv = (xz - rect.xy) * rect.z, where rect.xy is
 * the field's minimum corner and rect.z = 1 / size. U grows with +X and V with +Z. The height field covers `size`
 * world units square, centred 30% of its size ahead of the camera and snapped to whole texels, so recentring never
 * resamples. Stamps outside the field are dropped (stamp() returns false).
 */

/** The dune field's wind directions (they shape the dunes and must match atmosphere.uniforms.uWind1..3). */
const DEG = Math.PI / 180;
const W1 = new THREE.Vector2(0.94, 0.34).normalize();
const W2 = W1.clone().rotateAround(new THREE.Vector2(), 30 * DEG);
const W3 = W1.clone().rotateAround(new THREE.Vector2(), -52 * DEG);

export type StampKind = "footprint" | "dig" | "ridge" | "ring" | "shockwave" | "crater";
const KIND_ID: Record<StampKind, number> = { footprint: 0, dig: 1, ridge: 2, ring: 3, shockwave: 4, crater: 5 };
/** Peak height per unit radius per unit strength, for the field's energy bookkeeping. */
const KIND_AMP = [0.17, 0.33, 0.22, 0.08, 0.07, 0.9];

export interface GlowDecalOptions {
  texture: THREE.Texture;
  /** Centre in world XZ. */
  x: number;
  z: number;
  /** Size in world units along the decal's local X (texture u) and Z (texture v). */
  width: number;
  depth: number;
  /** Radians; positive turns +X toward +Z. */
  angle?: number;
  color?: THREE.ColorRepresentation;
  /** HDR multiplier. */
  intensity?: number;
}

export interface GlowDecal {
  set(o: Partial<GlowDecalOptions>): void;
  remove(): void;
}

/** GLSL the terrain includes in both stages to read the fields. */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D uField;
uniform vec4 uFieldRect;
uniform vec2 uFieldTexel;
uniform sampler2D uGlowMap;
uniform vec4 uGlowRect;

vec2 fieldUv(vec2 p) {
  return (p - uFieldRect.xy) * uFieldRect.z;
}

// RGBA at a world position: r height offset (world units), g churned sand 0..1. Zero outside the field or when idle.
vec4 fieldAt(vec2 p) {
  if (uFieldRect.w < 0.5) return vec4(0.0);
  vec2 uv = fieldUv(p);
  vec2 e = min(uv, 1.0 - uv);
  float edge = min(e.x, e.y);
  if (edge <= 0.0) return vec4(0.0);
  return texture2D(uField, uv) * smoothstep(0.0, 0.04, edge);
}

// Height slope (dh/dx, dh/dz) of the field at a world position, from central differences.
vec2 fieldSlope(vec2 p) {
  if (uFieldRect.w < 0.5) return vec2(0.0);
  vec2 uv = fieldUv(p);
  vec2 e = min(uv, 1.0 - uv);
  float edge = min(e.x, e.y);
  if (edge <= 0.0) return vec2(0.0);
  float t = uFieldTexel.x;
  float hl = texture2D(uField, uv - vec2(t, 0.0)).r;
  float hr = texture2D(uField, uv + vec2(t, 0.0)).r;
  float hd = texture2D(uField, uv - vec2(0.0, t)).r;
  float hu = texture2D(uField, uv + vec2(0.0, t)).r;
  return vec2(hr - hl, hu - hd) / (2.0 * uFieldTexel.y) * smoothstep(0.0, 0.04, edge);
}

// Emissive light from the glow field (already scaled by its intensity).
vec3 glowAt(vec2 p) {
  if (uGlowRect.w <= 0.0) return vec3(0.0);
  vec2 uv = (p - uGlowRect.xy) * uGlowRect.z;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec3(0.0);
  return texture2D(uGlowMap, uv).rgb * uGlowRect.w;
}
`;

const RELAX_FRAG = /* glsl */ `
uniform sampler2D tPrev;
uniform vec2 uShift;
uniform float uTexel;
uniform float uKeep;
uniform float uKeepChurn;
uniform float uDiffuse;
uniform float uEps;
varying vec2 vUv;
void main() {
  vec2 uv = vUv + uShift;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec4 c = texture2D(tPrev, uv);
  vec4 n = texture2D(tPrev, uv + vec2(uTexel, 0.0)) + texture2D(tPrev, uv - vec2(uTexel, 0.0))
         + texture2D(tPrev, uv + vec2(0.0, uTexel)) + texture2D(tPrev, uv - vec2(0.0, uTexel));
  c = mix(c, n * 0.25, uDiffuse);
  c.r = sign(c.r) * max(abs(c.r) * uKeep - uEps, 0.0);
  c.g = max(c.g * uKeepChurn - uEps, 0.0);
  c.ba = max(c.ba * uKeepChurn - uEps, 0.0);
  gl_FragColor = c;
}
`;

const STAMP_VERT = /* glsl */ `
attribute vec4 iA;
attribute vec2 iB;
uniform vec4 uRect;
varying vec2 vQ;
varying float vKind;
varying float vScale;
varying float vChurn;
vec2 extent(float k) {
  if (k < 0.5) return vec2(1.7, 1.25);
  if (k < 1.5) return vec2(1.05, 1.9);
  if (k < 2.5) return vec2(1.05, 1.6);
  if (k < 3.5) return vec2(1.35);
  if (k < 4.5) return vec2(1.05);
  return vec2(1.9);
}
void main() {
  float k = iB.y;
  vec2 q = position.xy * extent(k);
  float c = cos(iB.x);
  float s = sin(iB.x);
  vec2 w = iA.xy + iA.z * vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vec2 uv = (w - uRect.xy) * uRect.z;
  vQ = q;
  vKind = k;
  vScale = iA.z * iA.w;
  vChurn = min(abs(iA.w), 1.0);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

const STAMP_FRAG = /* glsl */ `
varying vec2 vQ;
varying float vKind;
varying float vScale;
varying float vChurn;
void main() {
  vec2 q = vQ;
  float r = length(q);
  float h = 0.0;
  float churn = 0.0;
  if (vKind < 0.5) {
    // footprint: an oval print, longer along local X (the direction of travel), with a slight rim
    float d = length(vec2(q.x * 0.62, q.y));
    h = -0.17 * smoothstep(1.0, 0.3, d) + 0.05 * exp(-pow((d - 1.05) / 0.2, 2.0));
    churn = 0.55 * smoothstep(1.25, 0.55, d);
  } else if (vKind < 1.5) {
    // dig: a trench segment along local X, sand heaped in berms either side
    float along = smoothstep(1.05, 0.55, abs(q.x));
    float y = abs(q.y);
    h = along * (-0.33 * smoothstep(1.0, 0.1, y) + 0.2 * exp(-pow((y - 1.3) / 0.33, 2.0)));
    churn = along * smoothstep(1.8, 0.8, y);
  } else if (vKind < 2.5) {
    // ridge: a raised bulge along local X
    float along = smoothstep(1.05, 0.4, abs(q.x));
    h = 0.22 * along * exp(-q.y * q.y * 2.5);
    churn = 0.6 * along * exp(-q.y * q.y * 1.5);
  } else if (vKind < 3.5) {
    // ring: a thin raised circle at the radius
    h = 0.08 * exp(-pow((r - 1.0) / 0.1, 2.0));
    churn = 0.3 * exp(-pow((r - 1.0) / 0.16, 2.0));
  } else if (vKind < 4.5) {
    // shockwave: concentric ripples, strongest toward the rim
    h = 0.07 * cos((1.0 - r) * 18.0) * smoothstep(1.02, 0.86, r) * r;
    churn = 0.5 * smoothstep(1.02, 0.7, r) * r;
  } else {
    // crater: a pit with a raised rim
    h = 0.42 * exp(-pow((r - 0.95) / 0.32, 2.0)) - 0.9 * exp(-pow(r / 0.72, 4.0));
    churn = smoothstep(1.4, 0.4, r);
  }
  gl_FragColor = vec4(h * vScale, churn * vChurn, 0.0, 0.0);
}
`;

const DECAL_VERT = /* glsl */ `
uniform vec4 uRect;
uniform vec2 uCenter;
uniform vec2 uSize;
uniform float uAngle;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec2 q = (uv - 0.5) * uSize;
  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 w = uCenter + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  gl_Position = vec4(((w - uRect.xy) * uRect.z) * 2.0 - 1.0, 0.0, 1.0);
}
`;

const DECAL_FRAG = /* glsl */ `
uniform sampler2D tMap;
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(tMap, vUv);
  gl_FragColor = vec4(uColor * t.rgb * t.a * uIntensity, t.a);
}
`;

const MAX_STAMPS = 256;
const GLOW_SIZE = 1600;

export class GroundService {
  readonly height: (x: number, z: number) => number;
  /** The worm sequence's analytic disturbances, read by the terrain shader (semantics in terrain.ts). */
  readonly features = {
    /** Thumper rings: (x, z, time of the last beat, on 0/1). */
    uThump: { value: new THREE.Vector4(0, 0, -100, 0) },
    /** Worm-sign ridge head: (x, z, amplitude, 0). */
    uSign: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSignDir: { value: new THREE.Vector2(1, 0) },
    uSignFrom: { value: new THREE.Vector2(0, 0) },
    /** Heave before a breach: (x, z, radius, height). */
    uMound: { value: new THREE.Vector4(0, 0, 10, 0) },
    /** Breach and dive holes: (x, z, radius, amount 0..1). */
    uHole: { value: new THREE.Vector4(0, 0, 10, 0) },
    uHole2: { value: new THREE.Vector4(0, 0, 10, 0) },
  };
  /** Field uniforms for any material that wants to read the fields (include GROUND_GLSL). */
  readonly uniforms: {
    uField: { value: THREE.Texture };
    uFieldRect: { value: THREE.Vector4 };
    uFieldTexel: { value: THREE.Vector2 };
    uGlowMap: { value: THREE.Texture };
    uGlowRect: { value: THREE.Vector4 };
  };
  /** Wind-fill speed multiplier (storms may raise it). */
  fillRate = 1;
  /** Glow field intensity; 0 turns the glow field off (no rendering, no sampling). */
  glowIntensity = 0;

  private renderer: THREE.WebGLRenderer;
  private floatOk: boolean;
  private res = 0;
  private size = 0;
  private x0 = 0;
  private z0 = 0;
  private placed = false;
  private rtA: THREE.WebGLRenderTarget | null = null;
  private rtB: THREE.WebGLRenderTarget | null = null;
  private relaxMat: THREE.ShaderMaterial;
  private relax: FullScreen;
  private stampGeo: THREE.InstancedBufferGeometry;
  private stampA: THREE.InstancedBufferAttribute;
  private stampB: THREE.InstancedBufferAttribute;
  private stampMat: THREE.ShaderMaterial;
  private stampScene = new THREE.Scene();
  private queued = 0;
  private maxPerFrame = 96;
  private energy = 0;
  private active = false;
  private needsClear = false;
  private glowRT: THREE.WebGLRenderTarget | null = null;
  private glowRes = 0;
  private glowScene = new THREE.Scene();
  private glowRectV = { value: new THREE.Vector4() };
  private decalGeo = new THREE.PlaneGeometry(1, 1);
  private decals = new Set<THREE.Mesh>();
  private blank: THREE.DataTexture;
  private nullCam = new THREE.Camera();
  private clearColor = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer, q: QualityBudget) {
    this.renderer = renderer;
    this.height = (x, z) => duneHeight(x, z, W1, W2, W3);
    this.floatOk = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    this.blank.needsUpdate = true;
    this.uniforms = {
      uField: { value: this.blank },
      uFieldRect: { value: new THREE.Vector4(0, 0, 1, 0) },
      uFieldTexel: { value: new THREE.Vector2(1, 1) },
      uGlowMap: { value: this.blank },
      uGlowRect: { value: new THREE.Vector4(0, 0, 1, 0) },
    };
    this.relaxMat = new THREE.ShaderMaterial({
      uniforms: {
        tPrev: { value: null },
        uShift: { value: new THREE.Vector2() },
        uTexel: { value: 1 },
        uKeep: { value: 1 },
        uKeepChurn: { value: 1 },
        uDiffuse: { value: 0 },
        uEps: { value: 0 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: RELAX_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.relax = new FullScreen(this.relaxMat);

    const quad = new THREE.PlaneGeometry(2, 2);
    this.stampGeo = new THREE.InstancedBufferGeometry();
    this.stampGeo.setIndex(quad.index);
    this.stampGeo.setAttribute("position", quad.getAttribute("position"));
    this.stampA = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.stampB = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.stampGeo.setAttribute("iA", this.stampA);
    this.stampGeo.setAttribute("iB", this.stampB);
    this.stampGeo.instanceCount = 0;
    this.stampMat = new THREE.ShaderMaterial({
      uniforms: { uRect: this.uniforms.uFieldRect },
      vertexShader: STAMP_VERT,
      fragmentShader: STAMP_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const stampMesh = new THREE.Mesh(this.stampGeo, this.stampMat);
    stampMesh.frustumCulled = false;
    this.stampScene.add(stampMesh);
    this.setQuality(q);
  }

  /* ------------------------------------------------------------ height field */

  /** World units per field texel. */
  get texel() {
    return this.size / Math.max(1, this.res);
  }

  /** Whether a world point is inside the height field right now. */
  contains(x: number, z: number) {
    if (!this.placed || !this.rtA) return false;
    return x > this.x0 && z > this.z0 && x < this.x0 + this.size && z < this.z0 + this.size;
  }

  /** World XZ → field UV (0..1 inside). */
  worldToField(x: number, z: number, out: THREE.Vector2) {
    return out.set((x - this.x0) / this.size, (z - this.z0) / this.size);
  }

  fieldToWorld(u: number, v: number, out: THREE.Vector2) {
    return out.set(this.x0 + u * this.size, this.z0 + v * this.size);
  }

  /**
   * Press a shape into the sand at a world point. `radius` is in world units; `strength` 1 is the natural depth
   * (negative inverts it); `angle` (radians, +X toward +Z) orients footprints, digs and ridges along their travel.
   * Peak height is about strength × radius × (footprint 0.17, dig 0.33, ridge 0.22, ring 0.08, shockwave 0.07,
   * crater 0.9). Returns false when the point is outside the field or this frame's stamp budget is spent.
   */
  stamp(kind: StampKind, x: number, z: number, radius: number, strength = 1, angle = 0): boolean {
    if (!this.rtA || !this.contains(x, z) || this.queued >= this.maxPerFrame || radius <= 0) return false;
    const i = this.queued++;
    const a = this.stampA.array as Float32Array;
    const b = this.stampB.array as Float32Array;
    a[i * 4] = x;
    a[i * 4 + 1] = z;
    a[i * 4 + 2] = radius;
    a[i * 4 + 3] = strength;
    b[i * 2] = angle;
    b[i * 2 + 1] = KIND_ID[kind];
    this.energy = Math.max(this.energy, Math.abs(strength) * radius * KIND_AMP[KIND_ID[kind]] + 0.05);
    return true;
  }

  /** Erase the whole field now. */
  clear() {
    this.energy = 0;
    this.needsClear = true;
  }

  /* -------------------------------------------------------------- glow field */

  /** Lay a texture on the dunes as emissive light (visible while glowIntensity > 0). */
  addGlowDecal(o: GlowDecalOptions): GlowDecal {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uRect: this.glowRectV,
        tMap: { value: o.texture },
        uCenter: { value: new THREE.Vector2(o.x, o.z) },
        uSize: { value: new THREE.Vector2(o.width, o.depth) },
        uAngle: { value: o.angle ?? 0 },
        uColor: { value: new THREE.Color(o.color ?? 0xffffff) },
        uIntensity: { value: o.intensity ?? 1 },
      },
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    mesh.frustumCulled = false;
    this.glowScene.add(mesh);
    this.decals.add(mesh);
    const u = mat.uniforms;
    return {
      set: (p) => {
        if (p.texture) u.tMap.value = p.texture;
        if (p.x !== undefined || p.z !== undefined) (u.uCenter.value as THREE.Vector2).set(p.x ?? u.uCenter.value.x, p.z ?? u.uCenter.value.y);
        if (p.width !== undefined || p.depth !== undefined) (u.uSize.value as THREE.Vector2).set(p.width ?? u.uSize.value.x, p.depth ?? u.uSize.value.y);
        if (p.angle !== undefined) u.uAngle.value = p.angle;
        if (p.color !== undefined) (u.uColor.value as THREE.Color).set(p.color);
        if (p.intensity !== undefined) u.uIntensity.value = p.intensity;
      },
      remove: () => {
        if (!this.decals.delete(mesh)) return;
        this.glowScene.remove(mesh);
        mat.dispose();
      },
    };
  }

  /* ----------------------------------------------------------------- frame */

  setQuality(q: QualityBudget) {
    this.maxPerFrame = Math.min(MAX_STAMPS, q.maxStampsPerFrame);
    if (q.groundFieldRes !== this.res || q.groundFieldSize !== this.size) {
      this.res = q.groundFieldRes;
      this.size = q.groundFieldSize;
      this.rtA?.dispose();
      this.rtB?.dispose();
      this.rtA = this.rtB = null;
      if (this.floatOk) {
        const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
        this.rtA = new THREE.WebGLRenderTarget(this.res, this.res, opts);
        this.rtB = new THREE.WebGLRenderTarget(this.res, this.res, opts);
      }
      this.placed = false;
      this.active = false;
      this.energy = 0;
      this.needsClear = true;
      this.uniforms.uFieldRect.value.w = 0;
      this.uniforms.uField.value = this.blank;
      this.uniforms.uFieldTexel.value.set(1 / this.res, this.size / this.res);
      (this.relaxMat.uniforms.uTexel as THREE.IUniform<number>).value = 1 / this.res;
    }
    if (q.glowFieldRes !== this.glowRes) {
      this.glowRes = q.glowFieldRes;
      this.glowRT?.dispose();
      this.glowRT = new THREE.WebGLRenderTarget(this.glowRes, this.glowRes, {
        type: this.floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: false,
        generateMipmaps: false,
      });
    }
  }

  /** Recentre, relax, apply this frame's stamps, render the glow field. Called by the orchestrator after the camera. */
  update(dt: number, camera: THREE.Camera, forward: THREE.Vector3) {
    const r = this.renderer;
    const cam = camera.position;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(this.clearColor);
    const prevAlpha = r.getClearAlpha();
    const prevAuto = r.autoClear;
    r.autoClear = false;

    if (this.rtA && this.rtB) {
      const S = this.size;
      const tau = S / this.res;
      const x0 = Math.round((cam.x + forward.x * S * 0.3 - S / 2) / tau) * tau;
      const z0 = Math.round((cam.z + forward.z * S * 0.3 - S / 2) / tau) * tau;
      const shiftX = this.placed ? (x0 - this.x0) / S : 0;
      const shiftZ = this.placed ? (z0 - this.z0) / S : 0;
      this.x0 = x0;
      this.z0 = z0;
      this.placed = true;
      const rect = this.uniforms.uFieldRect.value;
      rect.x = x0;
      rect.y = z0;
      rect.z = 1 / S;

      if (this.needsClear) {
        r.setClearColor(0x000000, 0);
        for (const rt of [this.rtA, this.rtB]) {
          r.setRenderTarget(rt);
          r.clear(true, false, false);
        }
        this.needsClear = false;
      }
      if (this.queued > 0) this.active = true;
      if (this.active) {
        const u = this.relaxMat.uniforms;
        const fill = Math.max(0, this.fillRate);
        const keep = Math.exp((-dt * fill) / 30);
        u.tPrev.value = this.rtA.texture;
        (u.uShift.value as THREE.Vector2).set(shiftX, shiftZ);
        u.uKeep.value = keep;
        u.uKeepChurn.value = Math.exp((-dt * fill) / 14);
        u.uDiffuse.value = 1 - Math.exp(-dt * 0.5 * fill);
        u.uEps.value = dt * 0.002 * fill;
        this.relax.render(r, this.rtB);
        const t = this.rtA;
        this.rtA = this.rtB;
        this.rtB = t;
        if (this.queued > 0) {
          this.stampA.addUpdateRange(0, this.queued * 4);
          this.stampB.addUpdateRange(0, this.queued * 2);
          this.stampA.needsUpdate = true;
          this.stampB.needsUpdate = true;
          this.stampGeo.instanceCount = this.queued;
          r.setRenderTarget(this.rtA);
          r.render(this.stampScene, this.nullCam);
          this.stampA.clearUpdateRanges();
          this.stampB.clearUpdateRanges();
        }
        this.energy = Math.max(0, this.energy * keep - dt * 0.002 * fill);
        if (this.energy <= 0.002 && this.queued === 0) {
          this.active = false;
          this.needsClear = true;
        }
      }
      rect.w = this.active ? 1 : 0;
      this.uniforms.uField.value = this.active ? this.rtA.texture : this.blank;
    }
    this.queued = 0;

    // Glow decals: redrawn every frame they are visible.
    const glowRect = this.uniforms.uGlowRect.value;
    if (this.glowRT && this.glowIntensity > 0 && this.decals.size > 0) {
      const tau = GLOW_SIZE / this.glowRes;
      const gx = Math.round((cam.x + forward.x * GLOW_SIZE * 0.35 - GLOW_SIZE / 2) / tau) * tau;
      const gz = Math.round((cam.z + forward.z * GLOW_SIZE * 0.35 - GLOW_SIZE / 2) / tau) * tau;
      glowRect.set(gx, gz, 1 / GLOW_SIZE, this.glowIntensity);
      this.glowRectV.value.copy(glowRect);
      r.setRenderTarget(this.glowRT);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.render(this.glowScene, this.nullCam);
      this.uniforms.uGlowMap.value = this.glowRT.texture;
    } else {
      glowRect.w = 0;
      this.uniforms.uGlowMap.value = this.blank;
    }

    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    r.autoClear = prevAuto;
  }

  dispose() {
    this.rtA?.dispose();
    this.rtB?.dispose();
    this.glowRT?.dispose();
    this.relax.dispose();
    this.relaxMat.dispose();
    this.stampGeo.dispose();
    this.stampMat.dispose();
    for (const m of this.decals) (m.material as THREE.Material).dispose();
    this.decals.clear();
    this.decalGeo.dispose();
    this.blank.dispose();
  }
}
