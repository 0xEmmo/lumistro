import * as THREE from "three";

/*
 * Static lightning (#10): branching bluish-white bolts that crackle inside the storm.
 *
 * A bolt is a main channel built by midpoint displacement, with forks and sub-forks peeling off it. It flickers
 * through 2-5 return strokes; forks join only some strokes, so the shape stutters like the real thing. Segments are
 * screen-space ribbons (a hot core and a soft glow) drawn additively in HDR. Two meshes share the geometry: one in
 * the scene (depth tested, so dunes hide distant bolts) and one the storm pass draws over the dust haze, depth-faded
 * against the scene so a bolt still reads through the dust without showing through a dune.
 */

const MAIN_LEVELS = 6; // 64 segments
const FORK_LEVELS = 4; // 16
const SUB_LEVELS = 3; // 8
const MAX_BOLTS = 3;
const SEG_PER_BOLT = 64 + 7 * 16 + 10 * 8;
const MAX_SEG = MAX_BOLTS * SEG_PER_BOLT;

const VERT = /* glsl */ `
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec2 aWI; // half width in pixels, brightness
uniform vec2 uRes;
varying float vAcross;
varying float vI;
varying float vDepth;
varying vec3 vWorld;
void main() {
  vec4 c0 = projectionMatrix * viewMatrix * vec4(aP0, 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(aP1, 1.0);
  if (aWI.y < 0.002 || c0.w < 0.5 || c1.w < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vI = 0.0;
    return;
  }
  vec2 s0 = c0.xy / c0.w;
  vec2 s1 = c1.xy / c1.w;
  vec2 d = (s1 - s0) * uRes;
  float len = max(length(d), 1e-3);
  vec2 dir = d / len;
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = aWI.x * 4.0;
  vec4 c = mix(c0, c1, position.x);
  vec2 off = (nrm * position.y + dir * (position.x * 2.0 - 1.0)) * w;
  c.xy += off / uRes * 2.0 * c.w;
  gl_Position = c;
  vAcross = position.y;
  vI = aWI.y;
  vDepth = c.w;
  vWorld = mix(aP0, aP1, position.x);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uCol;
uniform float uGain;
uniform float uFogDensity;
uniform float uFogScale;
#ifdef DEPTH_FADE
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform vec2 uNearFar;
#endif
varying float vAcross;
varying float vI;
varying float vDepth;
varying vec3 vWorld;
void main() {
  if (vI < 0.002) discard;
  float a2 = vAcross * vAcross;
  float core = exp(-a2 * 22.0);
  float glow = exp(-a2 * 3.0) * 0.16;
  float dist = length(vWorld - cameraPosition);
  float fog = exp(-pow(dist * uFogDensity * uFogScale, 1.25));
#ifdef DEPTH_FADE
  float z = texture2D(tDepth, gl_FragCoord.xy / uRes).r;
  float n = uNearFar.x;
  float f = uNearFar.y;
  float sceneZ = (n * f) / (f - z * (f - n));
  fog *= smoothstep(-8.0, 8.0, sceneZ - vDepth);
#endif
  vec3 col = uCol * vI * (core * 26.0 + glow * 3.0) * fog * uGain;
  gl_FragColor = vec4(col, 1.0);
}
`;

type Bolt = {
  active: boolean;
  t0: number;
  strokes: number;
  starts: Float32Array;
  durs: Float32Array;
  gains: Float32Array;
  end: number;
  intensity: number;
  seg0: number;
  segN: number;
  centre: THREE.Vector3;
};

export type Flash = { intensity: number; position: THREE.Vector3 };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export class Lightning {
  readonly mesh: THREE.Mesh;
  readonly overlay: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly overlayUniforms: Record<string, THREE.IUniform>;
  /** The brightest bolt this frame (intensity 0..1 and its centre): drives the flash lighting. */
  readonly flash: Flash = { intensity: 0, position: new THREE.Vector3() };
  private geo: THREE.InstancedBufferGeometry;
  private p0: THREE.InstancedBufferAttribute;
  private p1: THREE.InstancedBufferAttribute;
  private wi: THREE.InstancedBufferAttribute;
  private base: Float32Array;
  private mask: Uint8Array;
  private mat: THREE.ShaderMaterial;
  private overlayMat: THREE.ShaderMaterial;
  private bolts: Bolt[] = [];
  private pts = new Float32Array(((1 << MAIN_LEVELS) + 1) * 3);
  private sub = new Float32Array(((1 << FORK_LEVELS) + 1) * 3);
  /** Scratch for channel() only. */
  private d = new THREE.Vector3();
  private r = new THREE.Vector3();
  /** Scratch for the forks in strike(). */
  private fa = new THREE.Vector3();
  private fb = new THREE.Vector3();
  private fd = new THREE.Vector3();
  private fs = new THREE.Vector3();
  private dirty = false;

  constructor(fogDensity: THREE.IUniform<number>) {
    const quad = new THREE.BufferGeometry();
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setIndex(quad.getIndex());
    this.geo.setAttribute("position", quad.getAttribute("position"));
    this.p0 = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEG * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.p1 = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEG * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.wi = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEG * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("aP0", this.p0);
    this.geo.setAttribute("aP1", this.p1);
    this.geo.setAttribute("aWI", this.wi);
    this.geo.instanceCount = MAX_SEG;
    this.base = new Float32Array(MAX_SEG);
    this.mask = new Uint8Array(MAX_SEG);
    for (let i = 0; i < MAX_BOLTS; i++) {
      this.bolts.push({
        active: false,
        t0: 0,
        strokes: 0,
        starts: new Float32Array(6),
        durs: new Float32Array(6),
        gains: new Float32Array(6),
        end: 0,
        intensity: 0,
        seg0: i * SEG_PER_BOLT,
        segN: 0,
        centre: new THREE.Vector3(),
      });
    }
    const col = new THREE.Color(0.7, 0.8, 1.0);
    this.uniforms = {
      uRes: { value: new THREE.Vector2(1, 1) },
      uCol: { value: col },
      uGain: { value: 1 },
      uFogDensity: fogDensity,
      uFogScale: { value: 0.35 },
    };
    this.overlayUniforms = {
      uRes: this.uniforms.uRes,
      uCol: this.uniforms.uCol,
      uGain: { value: 0 },
      uFogDensity: fogDensity,
      uFogScale: { value: 0.35 },
      tDepth: { value: null },
      uNearFar: { value: new THREE.Vector2(0.5, 6000) },
    };
    const common = {
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    } as const;
    this.mat = new THREE.ShaderMaterial({ ...common, uniforms: this.uniforms });
    this.overlayMat = new THREE.ShaderMaterial({ ...common, uniforms: this.overlayUniforms, depthTest: false, defines: { DEPTH_FADE: 1 } });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.name = "storm-lightning";
    this.overlay = new THREE.Mesh(this.geo, this.overlayMat);
    this.overlay.frustumCulled = false;
    this.overlay.name = "storm-lightning-overlay";
    quad.dispose();
  }

  setResolution(w: number, h: number) {
    (this.uniforms.uRes.value as THREE.Vector2).set(w, h);
  }

  /** Any bolt alive. */
  get busy() {
    for (const b of this.bolts) if (b.active) return true;
    return false;
  }

  /**
   * Strike from `top` toward `bottom` (world). `crawler` bolts wander sideways inside the cloud instead of reaching
   * the ground. Returns false when every slot is busy.
   */
  strike(top: THREE.Vector3, bottom: THREE.Vector3, time: number, intensity: number, crawler: boolean): boolean {
    const bolt = this.bolts.find((b) => !b.active);
    if (!bolt) return false;
    bolt.active = true;
    bolt.t0 = time;
    bolt.intensity = intensity;
    const n = 2 + Math.floor(Math.random() * 4);
    bolt.strokes = n;
    let t = 0;
    for (let k = 0; k < n; k++) {
      bolt.starts[k] = t;
      bolt.durs[k] = rand(0.035, 0.075);
      bolt.gains[k] = k === 0 ? 1 : rand(0.45, 0.95);
      t += bolt.durs[k] + rand(0.03, 0.11);
    }
    bolt.end = t + 0.12;
    bolt.segN = 0;
    this.channel(bolt, top, bottom, MAIN_LEVELS, crawler ? 0.28 : 0.2, crawler ? 1.6 : 2.2, 1, 0xff);
    // Forks off the main channel, and forks off the forks. The main channel's points are still in this.pts.
    const main = this.pts;
    const N = 1 << MAIN_LEVELS;
    const mainLen = top.distanceTo(bottom);
    const start = this.fa;
    const end = this.fb;
    const fdir = this.fd;
    const side = this.fs;
    let forks = 0;
    let subs = 0;
    for (let i = 4; i < N - 6 && forks < 7; i += 2 + Math.floor(Math.random() * 6)) {
      if (Math.random() > (crawler ? 0.55 : 0.4)) continue;
      forks++;
      start.set(main[i * 3], main[i * 3 + 1], main[i * 3 + 2]);
      fdir.set(main[(i + 1) * 3] - main[i * 3], main[(i + 1) * 3 + 1] - main[i * 3 + 1], main[(i + 1) * 3 + 2] - main[i * 3 + 2]).normalize();
      this.randomPerp(fdir, side);
      const ang = rand(0.45, 1.05);
      fdir.multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
      if (!crawler) fdir.y = Math.min(fdir.y, -0.15);
      fdir.normalize();
      const len = mainLen * rand(0.12, 0.38) * (1 - (i / N) * 0.6);
      end.copy(start).addScaledVector(fdir, len);
      const mask = 1 | (Math.random() < 0.6 ? 2 : 0) | (Math.random() < 0.4 ? 4 : 0) | (Math.random() < 0.3 ? 8 : 0);
      const forkStart = bolt.segN;
      this.channel(bolt, start, end, FORK_LEVELS, 0.26, 1.25, 0.55, mask);
      // Sub-forks from this fork's points (read back from the segments just written).
      const pa = this.p0.array as Float32Array;
      for (let s = 0; s < 2 && subs < 10; s++) {
        if (Math.random() > 0.55) continue;
        const seg = bolt.seg0 + forkStart + 3 + Math.floor(Math.random() * 10);
        start.set(pa[seg * 3], pa[seg * 3 + 1], pa[seg * 3 + 2]);
        this.randomPerp(fdir, side);
        side.multiplyScalar(0.8).addScaledVector(fdir, 0.6).normalize();
        end.copy(start).addScaledVector(side, len * rand(0.25, 0.5));
        this.channel(bolt, start, end, SUB_LEVELS, 0.3, 0.8, 0.35, mask & (Math.random() < 0.5 ? 1 : 3));
        subs++;
      }
    }
    // Clear the rest of this bolt's slots.
    const wa = this.wi.array as Float32Array;
    for (let k = bolt.segN; k < SEG_PER_BOLT; k++) {
      const g = bolt.seg0 + k;
      wa[g * 2 + 1] = 0;
      this.base[g] = 0;
    }
    bolt.centre.lerpVectors(top, bottom, crawler ? 0.5 : 0.35);
    this.p0.needsUpdate = true;
    this.p1.needsUpdate = true;
    this.dirty = true;
    return true;
  }

  private randomPerp(dir: THREE.Vector3, out: THREE.Vector3) {
    out.set(gauss(), gauss(), gauss());
    out.addScaledVector(dir, -out.dot(dir));
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0).addScaledVector(dir, -dir.x);
    return out.normalize();
  }

  /** Midpoint displacement from a to b into this bolt's segment slots. */
  private channel(bolt: Bolt, a: THREE.Vector3, b: THREE.Vector3, levels: number, jag: number, width: number, bright: number, mask: number) {
    const N = 1 << levels;
    if (bolt.segN + N > SEG_PER_BOLT) return;
    const p = levels === MAIN_LEVELS ? this.pts : this.sub;
    p[0] = a.x;
    p[1] = a.y;
    p[2] = a.z;
    p[N * 3] = b.x;
    p[N * 3 + 1] = b.y;
    p[N * 3 + 2] = b.z;
    const dir = this.d;
    const perp = this.r;
    for (let step = N >> 1; step >= 1; step >>= 1) {
      for (let i = step; i < N; i += step * 2) {
        const i0 = (i - step) * 3;
        const i1 = (i + step) * 3;
        dir.set(p[i1] - p[i0], p[i1 + 1] - p[i0 + 1], p[i1 + 2] - p[i0 + 2]);
        const len = dir.length();
        dir.divideScalar(Math.max(len, 1e-4));
        this.randomPerp(dir, perp);
        const k = len * jag * gauss();
        p[i * 3] = (p[i0] + p[i1]) * 0.5 + perp.x * k;
        p[i * 3 + 1] = (p[i0 + 1] + p[i1 + 1]) * 0.5 + perp.y * k;
        p[i * 3 + 2] = (p[i0 + 2] + p[i1 + 2]) * 0.5 + perp.z * k;
      }
    }
    const pa = this.p0.array as Float32Array;
    const pb = this.p1.array as Float32Array;
    const wa = this.wi.array as Float32Array;
    for (let i = 0; i < N; i++) {
      const g = bolt.seg0 + bolt.segN + i;
      pa[g * 3] = p[i * 3];
      pa[g * 3 + 1] = p[i * 3 + 1];
      pa[g * 3 + 2] = p[i * 3 + 2];
      pb[g * 3] = p[(i + 1) * 3];
      pb[g * 3 + 1] = p[(i + 1) * 3 + 1];
      pb[g * 3 + 2] = p[(i + 1) * 3 + 2];
      // Thinner and dimmer toward the tip.
      const along = i / N;
      wa[g * 2] = width * (1 - along * 0.45);
      wa[g * 2 + 1] = 0;
      this.base[g] = bright * (1 - along * 0.35);
      this.mask[g] = mask;
    }
    bolt.segN += N;
  }

  /** Advance the flicker. Returns the strongest flash this frame (also in `flash`). */
  update(time: number): Flash {
    const wa = this.wi.array as Float32Array;
    let best = 0;
    for (const bolt of this.bolts) {
      if (!bolt.active) continue;
      const age = time - bolt.t0;
      if (age > bolt.end || age < 0) {
        bolt.active = false;
        for (let k = 0; k < bolt.segN; k++) wa[(bolt.seg0 + k) * 2 + 1] = 0;
        this.dirty = true;
        continue;
      }
      // Which stroke is lit; between strokes the channel keeps a faint afterglow.
      let level = 0;
      let stroke = -1;
      for (let k = 0; k < bolt.strokes; k++) {
        const s = bolt.starts[k];
        const e = s + bolt.durs[k];
        if (age >= s && age < e) {
          stroke = k;
          const x = (age - s) / bolt.durs[k];
          level = bolt.gains[k] * (x < 0.15 ? x / 0.15 : 1 - (x - 0.15) * 0.55);
          break;
        }
        if (age >= e) level = Math.max(level, 0.07 * Math.exp(-(age - e) * 14));
      }
      const g = level * bolt.intensity;
      const bit = stroke >= 0 ? 1 << Math.min(stroke, 3) : 0;
      for (let k = 0; k < bolt.segN; k++) {
        const i = bolt.seg0 + k;
        const on = stroke < 0 || (this.mask[i] & bit) !== 0 ? 1 : 0.06;
        wa[i * 2 + 1] = this.base[i] * g * on;
      }
      this.dirty = true;
      if (g > best) {
        best = g;
        this.flash.position.copy(bolt.centre);
      }
    }
    if (this.dirty) {
      this.wi.needsUpdate = true;
      this.dirty = false;
    }
    this.flash.intensity = best;
    return this.flash;
  }

  clear() {
    for (const bolt of this.bolts) bolt.active = false;
    (this.wi.array as Float32Array).fill(0);
    this.wi.needsUpdate = true;
    this.flash.intensity = 0;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.overlayMat.dispose();
  }
}
