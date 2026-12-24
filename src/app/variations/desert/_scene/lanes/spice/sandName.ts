import * as THREE from "three";
import { clamp } from "../../common";
import { FULLSCREEN_VERT } from "../../core/fullscreen";
import type { PostPass } from "../../core/post";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { floatTargetType, PingPong, sideFor } from "./gpgpu";
import { fontsReady, measureGlyphs, rasterizeGlyphs, sampleGrains, type GlyphLayout } from "./glyphs";
import { SP_CURL_GLSL, SP_SIMPLEX_GLSL } from "./glsl";

/*
 * #8 A name made of sand. The hero h1 ([data-sand-name]) is measured glyph by glyph and redrawn in the same font, then
 * sampled into grains (quality.maxSandGrains). The grains live on the GPU: springs pull them home, a little curl noise
 * keeps them alive, the cursor blows them like wind, and when the worm is up its body (the projected spine) ploughs
 * through them: they scatter along its path, fall, and drift back into the letters as the sand settles.
 *
 * Grains stay about 2-3 CSS px however large the name is set. When the tier's grain budget cannot fill strokes that
 * size (large screens), the stroke interiors are filled with a sand texture cut from the same glyph raster (crisp
 * letter edges), and that fill erodes grain by grain wherever the simulated grains have been carried off: a coverage
 * pass draws every grain at its home, weighted by how settled it is, into a small map the fill reads.
 *
 * They are drawn into the HDR scene (post slot 'scene'), so the grade, the sun's glare, bloom and spice vision all
 * touch them. The h1 stays in the DOM as the accessible truth; it is hidden only once the grains are on screen, and
 * comes back whenever they can't be drawn (low tier, reduced motion, no float targets, an error).
 */

const MAX_WORM = 16;

const SIM = /* glsl */ `
precision highp float;
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tHome;
uniform float uDt;
uniform float uTime;
uniform float uScale;
uniform vec3 uPointer;
uniform vec2 uPointerVel;
uniform float uWindR;
uniform vec3 uWorm[${MAX_WORM}];
uniform vec2 uWormVel;
uniform vec2 uGust;
uniform float uGustW;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
${SP_SIMPLEX_GLSL}
${SP_CURL_GLSL}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(tPos, c, 0);
  vec4 V = texelFetch(tVel, c, 0);
  vec4 H = texelFetch(tHome, c, 0);
  float seed = H.z;
  float S = uScale;
  vec3 p = P.xyz;
  vec3 v = V.xyz;
  float dist = P.w;
  vec3 home = vec3(H.xy, 0.0);

  // Disturbance relaxes on each grain's own clock, so the letters refill in a ripple.
  dist = max(dist - uDt * mix(0.2, 0.5, seed), 0.0);
  float calm = 1.0 - dist;
  float k = mix(1.5, 72.0, calm * calm);
  float damp = mix(1.0, 10.5, calm);
  vec3 a = (home - p) * k - v * damp;
  vec2 cf = spCurl2(vec3(p.xy / (S * 0.35), uTime * 0.22 + seed * 3.0));
  a.xy += cf * S * (0.05 + 2.4 * dist);
  a.y += dist * dist * S * 2.8;

  // Cursor wind: grains are blown along the pointer's motion and pushed out of its way.
  vec2 dp = p.xy - uPointer.xy;
  float R = uWindR;
  float fall = exp(-dot(dp, dp) / (R * R)) * uPointer.z;
  float sp = length(uPointerVel);
  vec2 push = uPointerVel * 2.0 + normalize(dp + vec2(1e-3)) * S * 6.0 * (0.35 + min(sp / 900.0, 1.6));
  a.xy += push * fall;
  a.z += fall * S * 3.0 * (seed - 0.3);
  dist = max(dist, fall * 0.4 * min(sp / 600.0, 1.0));

  // The worm ploughs through: grains inside its body fly out of its path and along its motion.
  for (int i = 0; i < ${MAX_WORM - 1}; i++) {
    vec3 A = uWorm[i];
    vec3 B = uWorm[i + 1];
    if (A.z <= 0.0 || B.z <= 0.0) continue;
    vec2 ab = B.xy - A.xy;
    float tt = clamp(dot(p.xy - A.xy, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
    vec2 cp = A.xy + ab * tt;
    float r = mix(A.z, B.z, tt) * 1.4;
    vec2 off = p.xy - cp;
    float d = length(off);
    if (d < r) {
      float w = 1.0 - d / r;
      vec2 n = off / max(d, 1e-3);
      a.xy += (n * S * 42.0 + uWormVel * 3.2) * w;
      a.z += S * 30.0 * w * (0.4 + seed);
      dist = max(dist, 0.75 + 0.25 * w);
    }
  }

  // A gust sweeps across the name, upwind to downwind.
  float gf = exp(-pow((p.x - uGust.x) / uGustW, 2.0)) * uGust.y;
  a.xy += vec2(1.0, -0.3 - seed * 0.6) * S * 9.0 * gf;
  a.z += gf * S * 4.0 * seed;
  dist = max(dist, gf * 0.5 * (0.25 + 0.75 * seed));

  v += a * uDt;
  p += v * uDt;
  p.z = clamp(p.z, -S * 0.5, S * 3.0);
  oPos = vec4(p, dist);
  oVel = vec4(v, 0.0);
}
`;

const VERT = /* glsl */ `
precision highp float;
uniform sampler2D tPos;
uniform sampler2D tHome;
uniform float uSide;
uniform vec2 uOrigin;
uniform vec2 uView;
uniform float uPx;
uniform float uSize;
uniform float uAlpha;
uniform float uTime;
uniform vec3 uSunUV;
varying vec3 vCol;
varying vec2 vLight;
varying float vGlint;
varying float vA;
void main() {
  int side = int(uSide);
  ivec2 c = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 P = texelFetch(tPos, c, 0);
  vec4 H = texelFetch(tHome, c, 0);
  float seed = H.z;
  vec2 px = uOrigin + P.xy;
  float near = 1.0 / (1.0 - clamp(P.z / 700.0, -0.4, 0.75));
  vec2 ndc = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0);
  float size = uSize * mix(0.78, 1.28, fract(seed * 17.3)) * near * (1.0 + P.w * 0.25);
  gl_PointSize = max(size * uPx, 1.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vCol = mix(vec3(0.014, 0.008, 0.0045), vec3(0.046, 0.025, 0.012), fract(seed * 7.7)) * (1.0 + P.w * 1.6);
  vec2 sunPx = vec2(uSunUV.x, 1.0 - uSunUV.y) * uView;
  vLight = normalize(sunPx - px + vec2(1e-3));
  float tw = sin(uTime * (1.2 + 3.2 * fract(seed * 53.1)) + seed * 90.0);
  vGlint = pow(max(tw, 0.0), 16.0) * step(0.84, fract(seed * 11.3)) * (0.35 + 0.65 * uSunUV.z);
  vA = uAlpha;
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunCol;
uniform float uTrance;
varying vec3 vCol;
varying vec2 vLight;
varying float vGlint;
varying float vA;
layout(location = 0) out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  vec3 n = vec3(q, sqrt(1.0 - r2));
  vec3 L = normalize(vec3(vLight, 0.85));
  float diff = max(dot(n, L), 0.0);
  vec3 col = vCol * (0.5 + 0.95 * diff) + uSunCol * 0.01 * diff * diff;
  vec3 Hv = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, Hv), 0.0), 36.0);
  col += uSunCol * (spec * 0.035 + vGlint * spec * 0.8);
  col += vec3(1.0, 0.42, 0.08) * uTrance * (0.04 + 0.6 * vGlint);
  float a = smoothstep(1.0, 0.62, r2) * vA;
  outColor = vec4(col * a, a);
}
`;

/** Coverage: each grain at its home, weighted by how settled it is (R) over a plain count (G), into a small map. */
const COV_VERT = /* glsl */ `
precision highp float;
uniform sampler2D tPos;
uniform sampler2D tHome;
uniform float uSide;
uniform vec4 uRect;
uniform float uPt;
varying float vS;
void main() {
  int side = int(uSide);
  ivec2 c = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 P = texelFetch(tPos, c, 0);
  vec4 H = texelFetch(tHome, c, 0);
  float away = length(P.xy - H.xy);
  vS = (1.0 - smoothstep(0.04, 0.4, P.w)) * (1.0 - smoothstep(2.0, 8.0, away));
  vec2 uv = (H.xy - uRect.xy) / uRect.zw;
  gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
  gl_PointSize = uPt;
}
`;

const COV_FRAG = /* glsl */ `
precision highp float;
varying float vS;
layout(location = 0) out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float w = max(1.0 - dot(q, q), 0.0);
  outColor = vec4(vS * w, w, 0.0, 0.0);
}
`;

/** The stroke fill: the glyph raster as a bed of tiny lit grains (jittered cells), eroding where the coverage drops. */
const FILL_VERT = /* glsl */ `
precision highp float;
uniform vec2 uOrigin;
uniform vec2 uView;
varying vec2 vUv;
varying vec2 vPx;
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  vPx = uOrigin + position.xy;
  vUv = uv;
  gl_Position = vec4(vPx.x / uView.x * 2.0 - 1.0, 1.0 - vPx.y / uView.y * 2.0, 0.0, 1.0);
}
`;

const FILL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tMask;
uniform sampler2D tCov;
uniform float uCell;
uniform float uTime;
uniform vec3 uSunUV;
uniform vec3 uSunCol;
uniform float uTrance;
uniform vec2 uView;
uniform float uAlpha;
varying vec2 vUv;
varying vec2 vPx;
varying vec2 vLocal;
layout(location = 0) out vec4 outColor;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  float m = texture(tMask, vUv).r;
  if (m < 0.004) discard;
  vec2 cv = texture(tCov, vec2(vUv.x, 1.0 - vUv.y)).rg;
  float settled = cv.g > 0.05 ? clamp(cv.r / cv.g, 0.0, 1.0) : 1.0;
  vec2 g = vLocal / uCell;
  vec2 ip = floor(g);
  vec2 fp = fract(g);
  float best = 9.0;
  vec2 bo = vec2(0.0);
  vec2 bid = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 id = ip + o;
      vec2 c = o + 0.15 + 0.7 * vec2(h21(id), h21(id + 17.17)) - fp;
      float d = dot(c, c);
      if (d < best) {
        best = d;
        bo = c;
        bid = id;
      }
    }
  }
  float hs = h21(bid + 3.7);
  float rad = mix(0.55, 0.8, h21(bid + 9.1));
  vec2 q = -bo / rad;
  float r2 = min(dot(q, q), 1.0);
  vec3 n = normalize(vec3(q, sqrt(1.0 - r2) + 0.05));
  vec2 sunPx = vec2(uSunUV.x, 1.0 - uSunUV.y) * uView;
  vec3 L = normalize(vec3(normalize(sunPx - vPx + vec2(1e-3)), 0.85));
  float diff = max(dot(n, L), 0.0);
  vec3 base = mix(vec3(0.014, 0.008, 0.0045), vec3(0.046, 0.025, 0.012), hs);
  vec3 col = base * (0.5 + 0.95 * diff) + uSunCol * 0.01 * diff * diff;
  vec3 Hv = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, Hv), 0.0), 36.0);
  float tw = sin(uTime * (1.2 + 3.2 * fract(hs * 53.1)) + hs * 90.0);
  float glint = pow(max(tw, 0.0), 16.0) * step(0.97, fract(hs * 11.3)) * (0.35 + 0.65 * uSunUV.z);
  col += uSunCol * (spec * 0.035 + glint * spec * 0.8);
  col += vec3(1.0, 0.42, 0.08) * uTrance * (0.04 + 0.6 * glint);
  col *= mix(1.0, 0.5, smoothstep(0.8, 1.0, r2));
  float keep = smoothstep(hs * 0.9, hs * 0.9 + 0.1, settled);
  float a = m * keep * uAlpha;
  outColor = vec4(col * a, a);
}
`;

interface StrokeFill {
  mask: THREE.DataTexture;
  rt: THREE.WebGLRenderTarget;
  scene: THREE.Scene;
  covMat: THREE.ShaderMaterial;
  quad: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
}

export class SandNameSystem implements System {
  readonly name = "sandName";
  private ctx!: Ctx;
  private q!: QualityBudget;
  private el: HTMLElement | null = null;
  private section: HTMLElement | null = null;
  private sim: PingPong | null = null;
  private simMat: THREE.ShaderMaterial | null = null;
  private home: THREE.DataTexture | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private mat: THREE.ShaderMaterial | null = null;
  private fill: StrokeFill | null = null;
  private overlay = new THREE.Scene();
  private overlayCam = new THREE.Camera();
  private pass: PostPass | null = null;
  private removePass: (() => void) | null = null;
  private layout: GlyphLayout | null = null;
  private offX = 0;
  private offY = 0;
  private docTop = 0;
  private boxW = 0;
  private boxH = 0;
  private elW = 0;
  private elH = 0;
  private ready = false;
  private building = false;
  private disposed = false;
  private hidden = false;
  private drawnAt = -1;
  private readyFor = 0;
  private gustT = -1;
  private rebuildIn = -1;
  private visible = false;
  private headPrev = new THREE.Vector2();
  private headVel = new THREE.Vector2();
  private headValid = false;
  private wormArr: THREE.Vector3[] = Array.from({ length: MAX_WORM }, () => new THREE.Vector3());
  private v = new THREE.Vector3();
  private vv = new THREE.Vector3();
  private originX = 0;
  private originY = 0;

  init(ctx: Ctx) {
    this.ctx = ctx;
    this.q = ctx.quality.budget;
    this.el = ctx.dom.query<HTMLElement>("[data-sand-name]");
    this.section = this.el?.closest<HTMLElement>("[data-section]") ?? null;
    this.pass = {
      id: "sandName",
      slot: "scene",
      order: 20,
      enabled: false,
      render: (r, _input, output) => this.draw(r, output),
    };
    this.removePass = ctx.post.add(this.pass);
    void this.start();
  }

  private get allowed() {
    return !!this.el && !this.ctx.reduced && this.q.level >= 1 && !!floatTargetType(this.ctx.renderer, true);
  }

  private async start() {
    if (!this.allowed || this.building || !this.el) return;
    this.building = true;
    await fontsReady(this.el);
    this.building = false;
    if (this.disposed) return;
    this.build();
  }

  /* ------------------------------------------------------------------ build */

  private build() {
    const el = this.el;
    if (!el || !this.allowed) return;
    const layout = measureGlyphs(el);
    if (!layout) return;
    const scale = 2;
    const pad = 2;
    const raster = rasterizeGlyphs(layout, scale, pad);
    if (!raster) return;
    const img = raster.ctx.getImageData(0, 0, raster.width, raster.height);
    const n = Math.max(500, this.q.maxSandGrains);
    const grains = sampleGrains(img, scale, pad, n, 0.3, 11);
    if (!grains.count) return;
    this.teardownGpu();

    const side = sideFor(grains.count);
    const total = side * side;
    const home = new Float32Array(total * 4);
    const pos = new Float32Array(total * 4);
    const vel = new Float32Array(total * 4);
    for (let i = 0; i < total; i++) {
      const k = i < grains.count ? i : i % grains.count;
      home[i * 4] = grains.x[k];
      home[i * 4 + 1] = grains.y[k];
      home[i * 4 + 2] = Math.random();
      home[i * 4 + 3] = grains.edge[k];
      pos[i * 4] = grains.x[k];
      pos[i * 4 + 1] = grains.y[k];
    }
    this.home = new THREE.DataTexture(home, side, side, THREE.RGBAFormat, THREE.FloatType);
    this.home.needsUpdate = true;

    this.simMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tPos: { value: null },
        tVel: { value: null },
        tHome: { value: this.home },
        uDt: { value: 0 },
        uTime: { value: 0 },
        uScale: { value: layout.fontSize },
        uPointer: { value: new THREE.Vector3(-1e4, -1e4, 0) },
        uPointerVel: { value: new THREE.Vector2() },
        uWindR: { value: layout.fontSize * 0.75 },
        uWorm: { value: this.wormArr },
        uWormVel: { value: new THREE.Vector2() },
        uGust: { value: new THREE.Vector2(-1e4, 0) },
        uGustW: { value: layout.fontSize * 0.9 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SIM,
      depthTest: false,
      depthWrite: false,
    });
    this.sim = new PingPong(side, ["tPos", "tVel"], THREE.FloatType, this.simMat);
    this.sim.seed(this.ctx.renderer, [pos, vel]);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(total), 1));
    // Vertices are placed from gl_VertexID: give three a bounding sphere so it never computes one from this stub.
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geo.setDrawRange(0, grains.count);
    // About two grain spacings across packs the random scatter into solid letters (~95% cover). Past 3 CSS px that
    // reads as gravel, so large names keep fine grains (scaled to the font, 2-3 px) and fill the strokes instead.
    const packed = Math.sqrt(grains.inkArea / grains.count) * 2.05;
    const hybrid = packed > 3;
    const size = hybrid ? clamp(layout.fontSize * 0.0185, 2, 3) : clamp(packed, 1.2, 7);
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tPos: { value: null },
        tHome: { value: this.home },
        uSide: { value: side },
        uOrigin: { value: new THREE.Vector2() },
        uView: { value: new THREE.Vector2(1, 1) },
        uPx: { value: 1 },
        uSize: { value: size },
        uAlpha: { value: 1 },
        uTime: { value: 0 },
        uSunUV: { value: new THREE.Vector3(0.5, 0.5, 0) },
        uSunCol: this.ctx.atmosphere.uniforms.uSunCol,
        uTrance: this.ctx.atmosphere.uniforms.uTrance,
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.frustumCulled = false;
    points.renderOrder = 1;
    this.overlay.add(points);
    if (hybrid) this.fill = this.buildFill(img, scale, pad, size);

    const r = el.getBoundingClientRect();
    this.layout = layout;
    this.offX = layout.left - r.left;
    this.offY = layout.top - r.top;
    this.elW = r.width;
    this.elH = r.height;
    this.boxW = layout.width;
    this.boxH = layout.height;
    this.docTop = r.top + window.scrollY;
    this.originX = layout.left;
    this.originY = layout.top;
    this.ready = true;
  }

  private buildFill(img: ImageData, scale: number, pad: number, size: number): StrokeFill | null {
    const type = floatTargetType(this.ctx.renderer);
    const m = this.mat;
    if (!type || !m || !this.geo) return null;
    const { width: w, height: h, data } = img;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const mask = new THREE.DataTexture(alpha, w, h, THREE.RedFormat, THREE.UnsignedByteType);
    mask.unpackAlignment = 1;
    mask.minFilter = THREE.LinearFilter;
    mask.magFilter = THREE.LinearFilter;
    mask.generateMipmaps = false;
    mask.needsUpdate = true;

    // The raster's rect in layout px; the coverage map is a quarter of its resolution.
    const rw = w / scale;
    const rh = h / scale;
    const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.ceil(rw / 4)), Math.max(1, Math.ceil(rh / 4)), {
      type,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    const covMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tPos: { value: null },
        tHome: { value: this.home },
        uSide: m.uniforms.uSide,
        uRect: { value: new THREE.Vector4(-pad, -pad, rw, rh) },
        uPt: { value: 4 },
      },
      vertexShader: COV_VERT,
      fragmentShader: COV_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const scene = new THREE.Scene();
    const cov = new THREE.Points(this.geo, covMat);
    cov.frustumCulled = false;
    scene.add(cov);

    const quad = new THREE.BufferGeometry();
    const x0 = -pad;
    const y0 = -pad;
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([x0, y0, 0, x0 + rw, y0, 0, x0, y0 + rh, 0, x0 + rw, y0 + rh, 0]), 3));
    quad.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    quad.setIndex([0, 2, 1, 1, 2, 3]);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tMask: { value: mask },
        tCov: { value: rt.texture },
        uCell: { value: clamp(size * 0.62, 1.1, 2.2) },
        uTime: m.uniforms.uTime,
        uSunUV: m.uniforms.uSunUV,
        uSunCol: m.uniforms.uSunCol,
        uTrance: m.uniforms.uTrance,
        uOrigin: m.uniforms.uOrigin,
        uView: m.uniforms.uView,
        uAlpha: m.uniforms.uAlpha,
      },
      vertexShader: FILL_VERT,
      fragmentShader: FILL_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(quad, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 0;
    this.overlay.add(mesh);
    return { mask, rt, scene, covMat, quad, mat };
  }

  private teardownGpu() {
    this.ready = false;
    this.overlay.clear();
    if (this.fill) {
      this.fill.mask.dispose();
      this.fill.rt.dispose();
      this.fill.covMat.dispose();
      this.fill.quad.dispose();
      this.fill.mat.dispose();
      this.fill.scene.clear();
      this.fill = null;
    }
    this.sim?.dispose();
    this.simMat?.dispose();
    this.home?.dispose();
    this.geo?.dispose();
    this.mat?.dispose();
    this.sim = null;
    this.simMat = null;
    this.home = null;
    this.geo = null;
    this.mat = null;
  }

  private showDom() {
    if (this.hidden && this.el) {
      this.el.style.removeProperty("color");
      this.hidden = false;
    }
  }

  /* ------------------------------------------------------------------ frame */

  resize() {
    if (this.ready || this.building) this.rebuildIn = 0.25;
  }

  setQuality(q: QualityBudget) {
    const prev = this.q;
    this.q = q;
    if (q.level < 1) {
      this.teardownGpu();
      this.showDom();
      if (this.pass) this.pass.enabled = false;
      return;
    }
    if (q.maxSandGrains !== prev.maxSandGrains || !this.ready) this.rebuildIn = 0.05;
  }

  update(f: Frame) {
    const ctx = this.ctx;
    if (this.rebuildIn >= 0) {
      this.rebuildIn -= f.realDt;
      if (this.rebuildIn < 0) {
        if (this.ready) this.build();
        else void this.start();
      }
    }
    if (!this.ready || !this.sim || !this.simMat || !this.mat || !this.el) {
      if (this.pass) this.pass.enabled = false;
      return;
    }

    // Where the name is now: re-measure the h1 now and then, follow the scroll in between.
    if (f.index % 30 === 0) {
      const r = this.el.getBoundingClientRect();
      if (Math.abs(r.width - this.elW) > 1 || Math.abs(r.height - this.elH) > 1) {
        this.rebuildIn = 0.05;
      }
      this.docTop = r.top + f.scroll.y;
      this.originX = r.left + this.offX;
    }
    this.originY = this.docTop - f.scroll.y + this.offY;
    const vh = Math.max(1, ctx.canvas.clientHeight);
    const vw = Math.max(1, ctx.canvas.clientWidth);
    const S = this.layout?.fontSize ?? 100;
    this.visible = this.originY + this.boxH > -S * 2 && this.originY < vh + S * 2;
    const fade = this.section ? Number.parseFloat(this.section.style.opacity || "1") : 1;
    if (this.pass) this.pass.enabled = this.visible && fade > 0.01;
    if (!this.visible) return;

    // Hide the DOM name once the grains have been on screen past the canvas fade-in.
    if (this.drawnAt >= 0 && !this.hidden) {
      this.readyFor = ctx.canvas.dataset.ready === "true" ? this.readyFor + f.realDt : 0;
      if (this.readyFor > 1.9) {
        this.el.style.color = "transparent";
        this.hidden = true;
        this.gustT = 0.7;
      }
    }

    const u = this.simMat.uniforms;
    // Cursor wind.
    const inp = f.input;
    const recent = performance.now() / 1000 - inp.lastMoveTime < 0.12;
    const strength = inp.inside && inp.x >= 0 ? (recent ? 1 : 0.25) : 0;
    (u.uPointer.value as THREE.Vector3).set(inp.x - this.originX, inp.y - this.originY, strength);
    (u.uPointerVel.value as THREE.Vector2).copy(inp.velocity).clampLength(0, 3200);

    // The worm's body, projected to the screen.
    this.projectWorm(f, vw, vh);

    // The intro gust.
    if (this.gustT >= 0) {
      this.gustT += f.dt;
      const g = this.gustT - 0.7;
      const span = this.boxW + S * 3;
      (u.uGust.value as THREE.Vector2).set(-S * 1.5 + Math.max(g, 0) * span * 0.75, g > 0 && g < 1.7 ? 1 : 0);
      if (g > 1.7) this.gustT = -1;
    } else (u.uGust.value as THREE.Vector2).set(-1e4, 0);

    if (f.dt > 0) {
      u.uDt.value = Math.min(f.dt, 1 / 30);
      u.uTime.value = f.time;
      this.sim.step(ctx.renderer);
      const fill = this.fill;
      if (fill) {
        fill.covMat.uniforms.tPos.value = this.sim.texture(0);
        const r = ctx.renderer;
        this.sim.withState(r, () => {
          r.setRenderTarget(fill.rt);
          r.setClearColor(0x000000, 0);
          r.clear(true, false, false);
          r.render(fill.scene, this.overlayCam);
        });
      }
    }

    const m = this.mat.uniforms;
    m.tPos.value = this.sim.texture(0);
    (m.uOrigin.value as THREE.Vector2).set(this.originX, this.originY);
    (m.uView.value as THREE.Vector2).set(vw, vh);
    m.uTime.value = f.time;
    m.uAlpha.value = clamp(fade, 0, 1);
    (m.uSunUV.value as THREE.Vector3).copy(ctx.post.uniforms.uSunScreen.value as THREE.Vector3);
  }

  private projectWorm(f: Frame, vw: number, vh: number) {
    const u = this.simMat!.uniforms;
    const arr = this.wormArr;
    for (const p of arr) p.set(0, 0, 0);
    const api = this.ctx.api.get("worm");
    const w = api?.run ? api.worm : null;
    if (!w || !api?.emerged) {
      this.headValid = false;
      (u.uWormVel.value as THREE.Vector2).set(0, 0);
      return;
    }
    const cam = this.ctx.camera.camera;
    const pxScale = vh / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const NR = w.NR;
    let headX = 0;
    let headY = 0;
    let headOk = false;
    for (let k = 0; k < MAX_WORM; k++) {
      const i = Math.round((k / (MAX_WORM - 1)) * (NR - 1));
      const v = this.v.set(w.spine[i * 3], w.spine[i * 3 + 1], w.spine[i * 3 + 2]);
      const depth = -this.vv.copy(v).applyMatrix4(cam.matrixWorldInverse).z;
      if (depth < 1) continue;
      v.project(cam);
      const x = (v.x * 0.5 + 0.5) * vw;
      const y = (0.5 - v.y * 0.5) * vh;
      const r = (w.ringRadius[i] * pxScale) / depth;
      arr[k].set(x - this.originX, y - this.originY, Math.max(r, 2));
      if (k === MAX_WORM - 1) {
        headX = x;
        headY = y;
        headOk = true;
      }
    }
    const dt = Math.max(f.dt, 1e-3);
    if (headOk && this.headValid) {
      const vx = (headX - this.headPrev.x) / dt;
      const vy = (headY - this.headPrev.y) / dt;
      this.headVel.set(this.headVel.x + (vx - this.headVel.x) * 0.5, this.headVel.y + (vy - this.headVel.y) * 0.5).clampLength(0, 2500);
    } else this.headVel.set(0, 0);
    this.headPrev.set(headX, headY);
    this.headValid = headOk;
    (u.uWormVel.value as THREE.Vector2).copy(this.headVel);
  }

  private draw(r: THREE.WebGLRenderer, output: THREE.WebGLRenderTarget | null) {
    if (!this.ready || !this.mat) return;
    const w = Math.max(1, this.ctx.canvas.clientWidth);
    this.mat.uniforms.uPx.value = (output ? output.width : w) / w;
    r.setRenderTarget(output);
    r.render(this.overlay, this.overlayCam);
    if (this.drawnAt < 0) this.drawnAt = performance.now();
  }

  dispose() {
    this.disposed = true;
    this.removePass?.();
    this.removePass = null;
    this.teardownGpu();
    this.showDom();
  }
}
