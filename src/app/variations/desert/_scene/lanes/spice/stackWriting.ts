import * as THREE from "three";
import { clamp, DEG, SKY_GLSL, smoothstep } from "../../common";
import type { GlowDecal } from "../../core/ground";
import type { Ctx, Frame } from "../../core/types";
import { claimGlow } from "./glow";

/*
 * The hidden layer of spice vision (#6): the tech stack written as light into the dunes.
 *
 * Each word is two things. Its letters are a fine mesh draped over the dune surface (full texture resolution, depth
 * tested against the terrain, so nearer ridges cut it like real etching) and drawn as additive light. Under it, a
 * soft halo goes into the ground glow field (ctx.ground.addGlowDecal), so the light spills onto the sand and follows
 * every slope.
 *
 * Placement happens on each press, for the view of that moment: candidate points are sampled across the screen
 * (a few ray casts per frame, so the press never stalls), and every word goes on a dune face that turns toward the
 * camera, sized to a fixed screen height and stretched along the view (anamorphically, like road markings) so it
 * reads upright instead of foreshortened. Words never overlap each other or the page's own text.
 */

const TEX_H = 112; // word texture height (px)
const CAP = 0.5; // cap height as a fraction of the texture height
const NX = 9;
const NY = 9;
const RAYS_PER_FRAME = 14;
const MAX_WORDS = 12;
const SEG_X = 40;
const SEG_Z = 8;
const LIFT = 0.45;

type Word = {
  text: string;
  tex: THREE.CanvasTexture;
  aspect: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null;
  halo: GlowDecal | null;
  placed: boolean;
  delay: number;
  phase: number;
};

type Cand = { x: number; y: number; z: number; d: number; g: number; used: boolean };
type Box = { l: number; t: number; r: number; b: number };

const WORD_VERT = /* glsl */ `
${SKY_GLSL}
varying vec2 vUv;
varying float vFog;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vFog = fogFactor(length(wp.xyz - cameraPosition));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WORD_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uIntensity;
uniform float uClock;
uniform float uSeed;
varying vec2 vUv;
varying float vFog;
void main() {
  vec4 t = texture2D(map, vUv);
  if (t.a < 0.004) discard;
  // A slow sweep of light runs along the letters, as if the spice were still burning in.
  float sweep = 0.78 + 0.22 * sin(vUv.x * 7.0 - uClock * 1.9 + uSeed);
  vec3 col = t.rgb * t.a * uIntensity * sweep * (1.0 - vFog * 0.85);
  gl_FragColor = vec4(col, 0.0);
}
`;

export class StackWriting {
  private ctx: Ctx;
  private words: Word[] = [];
  private family = "";
  private building = false;
  private disposed = false;
  private pending: { sx: number; sy: number }[] = [];
  private cands: Cand[] = [];
  private placedAt = -1;
  private raised = false;
  /** A press came before the word textures were ready: place as soon as they are. */
  private beginPending = false;
  private haloTex: THREE.CanvasTexture | null = null;
  private P = new THREE.Vector3();
  private N = new THREE.Vector3();
  private V = new THREE.Vector3();
  private corner = new THREE.Vector3();
  /** Words placed by the last press. */
  placedCount = 0;
  /** Why candidates were turned down in the last placement (lab and debugging). */
  readonly rejects: Record<string, number> = {};

  constructor(ctx: Ctx) {
    this.ctx = ctx;
  }

  get ready() {
    return this.words.length > 0;
  }

  /** Build one glowing texture per word (once the display font has loaded). */
  async setWords(list: readonly string[]) {
    if (this.building || this.words.length || !list.length) return;
    this.building = true;
    const root = this.ctx.dom.root;
    const fam = root ? getComputedStyle(root).getPropertyValue("--font-dd-display").trim() : "";
    this.family = fam || '"Arial Black", sans-serif';
    const px = Math.round(TEX_H * CAP * 1.36);
    try {
      await document.fonts.load(`700 ${px}px ${this.family}`, list.join(" "));
    } catch {
      /* draw with the fallback */
    }
    if (this.disposed) return;
    for (const text of list.slice(0, 40)) this.words.push(this.makeWord(text, px));
    this.haloTex = this.makeHalo();
    this.building = false;
  }

  private makeWord(text: string, px: number): Word {
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d");
    const label = text.toUpperCase();
    const spacing = px * 0.14;
    let w = 64;
    if (g) {
      g.font = `700 ${px}px ${this.family}`;
      w = g.measureText(label).width + spacing * label.length;
    }
    const pad = TEX_H * 0.42;
    canvas.width = Math.ceil(w + pad * 2);
    canvas.height = TEX_H;
    if (g) {
      g.font = `700 ${px}px ${this.family}`;
      g.textBaseline = "alphabetic";
      g.textAlign = "left";
      const base = TEX_H * 0.5 + px * 0.36;
      const draw = (fill: string, blur: number, shadow: string) => {
        g.shadowBlur = blur;
        g.shadowColor = shadow;
        g.fillStyle = fill;
        let x = pad;
        for (const ch of label) {
          g.fillText(ch, x, base);
          x += g.measureText(ch).width + spacing;
        }
      };
      // A wide ember halo, a hot body, a pale core: light burned into the sand.
      draw("rgba(255,96,18,0.5)", px * 0.42, "rgba(255,84,10,1)");
      draw("rgba(255,150,56,1)", px * 0.1, "rgba(255,120,30,1)");
      g.shadowBlur = 0;
      g.lineWidth = Math.max(1, px * 0.035);
      g.strokeStyle = "rgba(255,240,206,0.95)";
      let x = pad;
      for (const ch of label) {
        g.strokeText(ch, x, base);
        x += g.measureText(ch).width + spacing;
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false; // canvas top = texture v 0 = the far side of the word, so letters stand up away from the camera
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 8;
    return { text, tex, aspect: canvas.width / canvas.height, mesh: null, halo: null, placed: false, delay: 0, phase: Math.random() * 6.28 };
  }

  /** The soft light pool under each word, drawn into the ground glow field. */
  private makeHalo() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 64;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,120,30,0.85)");
      grad.addColorStop(0.5, "rgba(255,84,14,0.35)");
      grad.addColorStop(1, "rgba(255,60,0,0)");
      g.setTransform(2, 0, 0, 1, 0, 0);
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace;
    return t;
  }

  private makeMesh(w: Word) {
    const geo = new THREE.PlaneGeometry(1, 1, SEG_X, SEG_Z);
    // Our own UVs: u left to right as seen from the camera, v 0 on the far edge (the tops of the letters).
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let j = 0; j <= SEG_Z; j++) {
      for (let i = 0; i <= SEG_X; i++) uv.setXY(j * (SEG_X + 1) + i, i / SEG_X, j / SEG_Z);
    }
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.ctx.atmosphere.uniforms,
        map: { value: w.tex },
        uIntensity: { value: 0 },
        uClock: { value: 0 },
        uSeed: { value: w.phase },
      },
      vertexShader: WORD_VERT,
      fragmentShader: WORD_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    this.ctx.scene.add(mesh);
    return mesh;
  }

  /** Lay a word's mesh over the dunes: centre (x, z), `W` across, `D` along the view direction (fx, fz). */
  private drape(w: Word, x: number, z: number, W: number, D: number, fx: number, fz: number) {
    if (!w.mesh) w.mesh = this.makeMesh(w);
    const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const h = this.ctx.ground.height;
    const rx = -fz;
    const rz = fx;
    for (let j = 0; j <= SEG_Z; j++) {
      const along = (0.5 - j / SEG_Z) * D;
      for (let i = 0; i <= SEG_X; i++) {
        const across = (i / SEG_X - 0.5) * W;
        const px = x + rx * across + fx * along;
        const pz = z + rz * across + fz * along;
        pos.setXYZ(j * (SEG_X + 1) + i, px, h(px, pz) + LIFT, pz);
      }
    }
    pos.needsUpdate = true;
  }

  /** Start placing for the current view. Ray casts run a few per frame; words appear as soon as placement finishes. */
  begin() {
    this.beginPending = !this.words.length;
    if (this.beginPending) return;
    for (const w of this.words) {
      w.placed = false;
      if (w.mesh) {
        w.mesh.visible = false;
        w.mesh.material.uniforms.uIntensity.value = 0;
      }
      w.halo?.set({ intensity: 0 });
    }
    this.placedCount = 0;
    this.cands = [];
    this.pending = [];
    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NX; ix++) {
        // Stagger rows so the grid does not line words up in columns.
        const jx = (iy % 2) * 0.5;
        this.pending.push({ sx: 0.06 + (0.88 * (ix + 0.25 + jx * 0.5)) / NX, sy: 0.2 + (0.78 * (iy + 0.5)) / NY });
      }
    }
    this.placedAt = -1;
  }

  private gather() {
    const ctx = this.ctx;
    const cam = ctx.camera.camera.position;
    const vw = Math.max(1, ctx.canvas.clientWidth);
    const vh = Math.max(1, ctx.canvas.clientHeight);
    const rect = ctx.canvas.getBoundingClientRect();
    const h = ctx.ground.height;
    for (let k = 0; k < RAYS_PER_FRAME && this.pending.length; k++) {
      const s = this.pending.pop()!;
      const P = this.P;
      if (!ctx.input.pick(rect.left + s.sx * vw, rect.top + s.sy * vh, P)) continue;
      const d = P.distanceTo(cam);
      if (d < 45 || d > 1400) continue;
      const e = 2.5;
      this.N.set(h(P.x - e, P.z) - h(P.x + e, P.z), 2 * e, h(P.x, P.z - e) - h(P.x, P.z + e)).normalize();
      this.V.copy(cam).sub(P).normalize();
      const g = this.N.dot(this.V);
      if (g < 0.06) continue;
      this.cands.push({ x: P.x, y: P.y, z: P.z, d, g, used: false });
    }
  }

  private project(x: number, z: number, out: { x: number; y: number }) {
    const cam = this.ctx.camera.camera;
    const v = this.corner.set(x, this.ctx.ground.height(x, z), z).project(cam);
    out.x = (v.x * 0.5 + 0.5) * this.ctx.canvas.clientWidth;
    out.y = (0.5 - v.y * 0.5) * this.ctx.canvas.clientHeight;
    return v.z < 1;
  }

  /** True when the dune point (x, z) is the first thing the view ray to it meets (no nearer ridge in front). */
  private visible(x: number, z: number) {
    const ctx = this.ctx;
    const cam = ctx.camera.camera;
    const y = ctx.ground.height(x, z);
    const v = this.corner.set(x, y, z).project(cam);
    if (v.z >= 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return false;
    const rect = ctx.canvas.getBoundingClientRect();
    const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (0.5 - v.y * 0.5) * rect.height;
    if (!ctx.input.pick(sx, sy, this.P)) return false;
    const want = Math.hypot(x - cam.position.x, y - cam.position.y, z - cam.position.z);
    return this.P.distanceTo(cam.position) > want * 0.94;
  }

  /** Greedy placement: every word on the best free candidate whose screen footprint is clear and mostly in view. */
  private placeAll(realTime: number) {
    const ctx = this.ctx;
    const cam = ctx.camera.camera;
    const vw = Math.max(1, ctx.canvas.clientWidth);
    const vh = Math.max(1, ctx.canvas.clientHeight);
    const pxScale = vh / 2 / Math.tan((cam.fov * DEG) / 2);
    // Cap height on screen: legible, never shouting.
    const capPx = clamp(vh * 0.034, 18, 34);
    const avoid: Box[] = ctx.dom.avoidRects().map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    const boxes: Box[] = [];
    const pt = { x: 0, y: 0 };
    let placed = 0;
    const rej = this.rejects;
    for (const k of Object.keys(rej)) delete rej[k];
    const no = (k: string) => {
      rej[k] = (rej[k] ?? 0) + 1;
    };
    for (const w of this.words) {
      if (placed >= MAX_WORDS) break;
      for (let attempt = 0; attempt < 4; attempt++) {
        let best: { c: Cand; box: Box; W: number; D: number; fx: number; fz: number; score: number } | null = null;
        for (const c of this.cands) {
          if (c.used) continue;
          const cap = (capPx * c.d) / pxScale;
          const H = cap / CAP;
          const W = H * w.aspect;
          const stretch = clamp(0.85 / c.g, 1, 4.5);
          const D = H * stretch;
          // The word faces the camera from where it lies.
          let fx = c.x - cam.position.x;
          let fz = c.z - cam.position.z;
          const fl = Math.hypot(fx, fz) || 1;
          fx /= fl;
          fz /= fl;
          const rx = -fz;
          const rz = fx;
          let l = Infinity;
          let t = Infinity;
          let r = -Infinity;
          let b = -Infinity;
          let ok = true;
          for (let k = 0; k < 4 && ok; k++) {
            const sx = k & 1 ? 0.5 : -0.5;
            const sz = k & 2 ? 0.5 : -0.5;
            ok = this.project(c.x + rx * W * sx + fx * D * sz, c.z + rz * W * sx + fz * D * sz, pt);
            l = Math.min(l, pt.x);
            r = Math.max(r, pt.x);
            t = Math.min(t, pt.y);
            b = Math.max(b, pt.y);
          }
          if (!ok) {
            no("behind");
            continue;
          }
          const bw = r - l;
          const bh = b - t;
          if (l < vw * 0.02 || r > vw * 0.98 || t < vh * 0.1 || b > vh * 0.99) {
            no("edge");
            continue;
          }
          if (bw > vw * 0.7 || bh > vh * 0.3 || bh < 8) {
            no(bw > vw * 0.7 ? "wide" : bh < 8 ? "flat" : "tall");
            continue;
          }
          const box = { l: l - 12, t: t - 8, r: r + 12, b: b + 8 };
          if (boxes.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) {
            no("overlap");
            continue;
          }
          let covered = 0;
          for (const a of avoid) {
            const ox = Math.max(0, Math.min(box.r, a.r) - Math.max(box.l, a.l));
            const oy = Math.max(0, Math.min(box.b, a.b) - Math.max(box.t, a.t));
            covered += ox * oy;
          }
          if (covered > (box.r - box.l) * (box.b - box.t) * 0.15) {
            no("text");
            continue;
          }
          const score = c.g * 1.4 - Math.abs(Math.log(c.d / 260)) * 0.5 - stretch * 0.08 + Math.random() * 0.2;
          if (!best || score > best.score) best = { c, box, W, D, fx, fz, score };
        }
        if (!best) break;
        best.c.used = true;
        // Most of the word must be in view: a nearer ridge may nick it, not swallow it.
        const { c, W, D, fx, fz } = best;
        const rx = -fz;
        const rz = fx;
        let seen = this.visible(c.x, c.z) ? 1 : 0;
        if (seen) {
          for (let k = 0; k < 4; k++) {
            const sx = k & 1 ? 0.38 : -0.38;
            const sz = k & 2 ? 0.3 : -0.3;
            if (this.visible(c.x + rx * W * sx + fx * D * sz, c.z + rz * W * sx + fz * D * sz)) seen++;
          }
        }
        if (seen < 4) {
          no("hidden");
          continue;
        }
        boxes.push(best.box);
        this.drape(w, c.x, c.z, W, D, fx, fz);
        const halo = { texture: this.haloTex!, x: c.x, z: c.z, width: W * 1.2, depth: D * 1.6, angle: Math.atan2(rz, rx), color: 0xffffff, intensity: 0 };
        if (w.halo) w.halo.set(halo);
        else w.halo = ctx.ground.addGlowDecal(halo);
        w.placed = true;
        w.delay = placed * 0.09 + Math.random() * 0.05;
        placed++;
        break;
      }
    }
    this.placedCount = placed;
    this.placedAt = realTime;
  }

  /** Per frame while spice vision is up. `trance` 0..1. */
  update(f: Frame, trance: number) {
    const ground = this.ctx.ground;
    if (trance > 0.001 && this.words.length) {
      if (this.beginPending) this.begin();
      if (this.pending.length) {
        // Under reduced motion there is only this one static frame: cast every ray now.
        do this.gather();
        while (f.reduced && this.pending.length);
        if (!this.pending.length) this.placeAll(f.realTime);
      }
      if (this.placedAt >= 0) {
        const t = f.realTime - this.placedAt;
        for (const w of this.words) {
          if (!w.placed || !w.mesh) continue;
          const lt = t - w.delay;
          // Ignite with a flash, then settle into a slow breathing glow with a faint flicker.
          const ignite = f.reduced ? 1 : smoothstep(0, 0.16, lt) * (1 + 1.4 * Math.exp(-Math.max(lt, 0) * 6));
          const breathe = f.reduced ? 1 : 0.84 + 0.16 * Math.sin(f.realTime * 1.4 + w.phase) + 0.04 * Math.sin(f.realTime * 9.7 + w.phase * 3);
          const k = trance * ignite * breathe;
          const u = w.mesh.material.uniforms;
          u.uIntensity.value = 1.9 * k;
          u.uClock.value = f.reduced ? 0 : f.realTime;
          w.mesh.visible = k > 0.002;
          w.halo?.set({ intensity: 0.9 * k });
        }
      }
      claimGlow(ground, "spiceWriting", true);
      this.raised = true;
    } else if (this.raised) {
      for (const w of this.words) {
        if (w.mesh) w.mesh.visible = false;
        w.halo?.set({ intensity: 0 });
      }
      claimGlow(ground, "spiceWriting", false);
      this.raised = false;
    }
    if (trance <= 0.001) this.beginPending = false;
  }

  /** Counters for the lab and debugging. */
  get stats() {
    return { words: this.words.length, pending: this.pending.length, cands: this.cands.length, placed: this.placedCount, rejects: this.rejects };
  }

  /** Whether this layer still needs the glow field this frame. */
  get active() {
    return this.raised;
  }

  dispose() {
    this.disposed = true;
    if (this.raised) claimGlow(this.ctx.ground, "spiceWriting", false);
    for (const w of this.words) {
      w.halo?.remove();
      if (w.mesh) {
        this.ctx.scene.remove(w.mesh);
        w.mesh.geometry.dispose();
        w.mesh.material.dispose();
      }
      w.tex.dispose();
    }
    this.words = [];
    this.haloTex?.dispose();
    this.haloTex = null;
  }
}
