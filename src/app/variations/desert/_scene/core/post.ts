import * as THREE from "three";
import { NOISE_GLSL } from "../common";
import { FullScreen, FULLSCREEN_VERT } from "./fullscreen";
import type { Atmosphere } from "./atmosphere";
import type { CameraDirector } from "./camera";
import type { Frame, QualityBudget } from "./types";

/*
 * The post-processing chain. Slots run in this order:
 *
 *   scene          → extra draws into the HDR scene target after the main render (overlays, HUD meshes)
 *   haze, storm, spiceVision, bloom
 *                  → full-screen HDR passes (linear light), ping-ponged; then the built-in bloom extraction
 *   grade          → the built-in grade (exposure, sun glow, ACES, colour, vignette, sRGB), then any LDR passes here
 *   letterbox-safe → LDR passes that should sit inside the cinema bars' safe area
 *   grain          → LDR passes, then the built-in grain
 *
 * With nothing registered and bloom off, a frame costs exactly what it did before the chain existed: one scene render
 * into the HDR target and one grade pass (with grain) to the screen. HDR and LDR ping-pong targets are allocated only
 * while a pass in those slots is enabled.
 */

export type PostSlot = "scene" | "haze" | "storm" | "spiceVision" | "bloom" | "grade" | "letterbox-safe" | "grain";
export const POST_SLOTS: readonly PostSlot[] = ["scene", "haze", "storm", "spiceVision", "bloom", "grade", "letterbox-safe", "grain"];
const HDR_SLOTS: readonly PostSlot[] = ["haze", "storm", "spiceVision", "bloom"];
const LDR_SLOTS: readonly PostSlot[] = ["grade", "letterbox-safe", "grain"];

export interface PostPass {
  readonly id: string;
  readonly slot: PostSlot;
  /** Within a slot, lower runs first (default 0). */
  order?: number;
  /** Skipped at zero cost while false. */
  enabled: boolean;
  /** Runs only when quality.postLevel >= minLevel (default 0). */
  minLevel?: number;
  /** An extra quality gate. */
  gate?(q: QualityBudget): boolean;
  /**
   * 'scene': draw into the HDR scene target (input is null, output is the scene target; do not clear it).
   * HDR slots: read `input` (linear HDR) and write every pixel of `output`.
   * LDR slots: read `input` (display sRGB) and write every pixel of `output`.
   */
  render(renderer: THREE.WebGLRenderer, input: THREE.Texture | null, output: THREE.WebGLRenderTarget | null, f: Frame): void;
  /** Drawing-buffer size in pixels. */
  setSize?(w: number, h: number): void;
  dispose?(): void;
}

/** A full-screen shader pass. Its material gets `tInput` (sampler2D), `uRes` (vec2 px) and `uTime` set each frame. */
export interface ShaderPass extends PostPass {
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: Record<string, THREE.IUniform>;
}

const GRADE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uExposure;
uniform float uHorizonY;
uniform float uShimmer;
uniform float uFade;
uniform vec3 uSunScreen;
uniform float uSunRadiusUV;
uniform float uSunTaps;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSaturation;
uniform float uVignette;
uniform float uGrain;
varying vec2 vUv;
${NOISE_GLSL}

// How much of the sun's disc is clear, read from the frame itself, so the worm can eclipse it.
float sunClear() {
  vec2 s = uSunScreen.xy;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  vec2 r = vec2(uSunRadiusUV * uRes.y / uRes.x, uSunRadiusUV);
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236;
    float k = i < 6 ? 0.3 : 0.7;
    vec2 o = vec2(cos(a + k), sin(a + k)) * r * k;
    vec3 c = texture2D(tScene, s + o).rgb;
    sum += dot(c, vec3(0.2126, 0.7152, 0.0722));
  }
  return smoothstep(1.5, 9.0, sum / 12.0);
}

vec3 aces(vec3 x) {
  const float a = 2.51; const float b = 0.03; const float c = 2.43; const float d = 0.59; const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vUv;
  // Heat shimmer hugging the horizon.
  if (uShimmer > 0.0) {
    float band = exp(-pow((uv.y - uHorizonY) * 9.0, 2.0));
    vec2 q = uv * vec2(uRes.x / uRes.y, 1.0);
    vec2 off = vec2(vnoise(q * vec2(26.0, 90.0) + vec2(0.0, uTime * 2.2)) - 0.5, vnoise(q * vec2(30.0, 70.0) - vec2(uTime * 1.7, 0.0)) - 0.5);
    uv += off * band * uShimmer * 0.004;
  }

  vec3 col = texture2D(tScene, uv).rgb * uExposure;
  col = col * uGain + uLift;
  if (uBloom > 0.0) col += texture2D(tBloom, vUv).rgb * uBloom;
  vec2 sd = (vUv - uSunScreen.xy) * vec2(uRes.x / uRes.y, 1.0);
  float sr = length(sd);
  float sv = uSunScreen.z > 0.001 ? uSunScreen.z * (uSunTaps > 0.5 ? sunClear() : 1.0) : 0.0;
  // Glow spreads over the bright sky; dark shapes in front of the sun keep their silhouette.
  float key = mix(0.3, 1.0, smoothstep(0.25, 1.1, dot(col, vec3(0.2126, 0.7152, 0.0722))));
  col += vec3(1.0, 0.8, 0.55) * sv * key * (0.85 * exp(-sr / 0.032) + 0.36 * exp(-sr / 0.15) + 0.12 * exp(-sr / 0.55));
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(0.9, 0.94, 1.1), (1.0 - smoothstep(0.0, 0.45, l)) * 0.4);
  col = mix(col, col * vec3(1.05, 1.0, 0.92), smoothstep(0.5, 1.0, l) * 0.35);
  if (uSaturation != 1.0) col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSaturation);
  vec2 c = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col *= mix(1.0 - 0.28 * uVignette, 1.0, smoothstep(1.15, 0.3, length(c)));
  col = toSRGB(col) * uFade;
  col += (hash12(vUv * uRes + fract(uTime * 7.0) * 113.0) - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}
`;

const GRAIN_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uRes;
uniform float uTime;
uniform float uGrain;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec3 col = texture2D(tInput, vUv).rgb;
  col += (hash12(vUv * uRes + fract(uTime * 7.0) * 113.0) - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}
`;

const BLOOM_PRE = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tInput, vUv).rgb * 4.0;
  s += texture2D(tInput, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  s = min(s / 8.0, vec3(64.0));
  float br = max(s.r, max(s.g, s.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  gl_FragColor = vec4(s * max(soft, br - uThreshold) / max(br, 1e-4), 1.0);
}
`;

const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tInput, vUv).rgb * 4.0;
  s += texture2D(tInput, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
  s += texture2D(tInput, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}
`;

const BLOOM_UP = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec2 t = uTexel;
  vec3 s = texture2D(tInput, vUv + vec2(-2.0, 0.0) * t).rgb;
  s += texture2D(tInput, vUv + vec2(2.0, 0.0) * t).rgb;
  s += texture2D(tInput, vUv + vec2(0.0, -2.0) * t).rgb;
  s += texture2D(tInput, vUv + vec2(0.0, 2.0) * t).rgb;
  s += texture2D(tInput, vUv + vec2(-1.0, -1.0) * t).rgb * 2.0;
  s += texture2D(tInput, vUv + vec2(1.0, -1.0) * t).rgb * 2.0;
  s += texture2D(tInput, vUv + vec2(-1.0, 1.0) * t).rgb * 2.0;
  s += texture2D(tInput, vUv + vec2(1.0, 1.0) * t).rgb * 2.0;
  gl_FragColor = vec4(s / 12.0 * uWeight, 1.0);
}
`;

const PASS_TEMPLATE_UNIFORMS = () => ({ tInput: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 } });

export class PostChain {
  /** Grade controls; defaults reproduce the original look. */
  readonly grade = {
    lift: new THREE.Vector3(0, 0, 0),
    gain: new THREE.Vector3(1, 1, 1),
    saturation: 1,
    vignette: 1,
    /** Multiplier on the original film grain. */
    grain: 1,
    /** Multiplier on the original heat shimmer. */
    shimmer: 1,
    /** Overall fade to black, 1 = none. */
    fade: 1,
  };
  readonly uniforms: Record<string, THREE.IUniform>;
  private renderer: THREE.WebGLRenderer;
  private atmosphere: Atmosphere;
  private director: CameraDirector;
  private height: (x: number, z: number) => number;
  private floatOk: boolean;
  private sceneRT: THREE.WebGLRenderTarget;
  private depth: THREE.DepthTexture | null = null;
  private hdr: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private ldr: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private gradeMat: THREE.ShaderMaterial;
  private gradeFS: FullScreen;
  private grainMat: THREE.ShaderMaterial;
  private grainFS: FullScreen;
  private passes: PostPass[] = [];
  private sorted = true;
  private budget: QualityBudget;
  private w = 4;
  private h = 4;
  private bloomReqs = new Map<string, { strength: number; threshold: number }>();
  private bloomMips: THREE.WebGLRenderTarget[] = [];
  private bloomPre: THREE.ShaderMaterial;
  private bloomDown: THREE.ShaderMaterial;
  private bloomUp: THREE.ShaderMaterial;
  private bloomFS: FullScreen;
  private sunVis = 0;
  private v = new THREE.Vector3();
  private failed = new Set<string>();
  private active: PostPass[] = [];
  private blank: THREE.DataTexture;

  constructor(renderer: THREE.WebGLRenderer, atmosphere: Atmosphere, director: CameraDirector, height: (x: number, z: number) => number, q: QualityBudget) {
    this.renderer = renderer;
    this.atmosphere = atmosphere;
    this.director = director;
    this.height = height;
    this.budget = q;
    this.floatOk = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    this.sceneRT = this.makeSceneRT(q.msaa);
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.uniforms = {
      tScene: { value: null },
      tBloom: { value: this.blank },
      uBloom: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uExposure: { value: 1 },
      uHorizonY: { value: 0.4 },
      uShimmer: { value: 1 },
      uFade: { value: 1 },
      uSunScreen: { value: new THREE.Vector3(0.5, 0.5, 0) },
      uSunRadiusUV: { value: 0.036 },
      uSunTaps: { value: 1 },
      uLift: { value: this.grade.lift },
      uGain: { value: this.grade.gain },
      uSaturation: { value: 1 },
      uVignette: { value: 1 },
      uGrain: { value: 0.04 },
    };
    this.gradeMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GRADE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.gradeFS = new FullScreen(this.gradeMat);
    this.grainMat = new THREE.ShaderMaterial({
      uniforms: { ...PASS_TEMPLATE_UNIFORMS(), uGrain: { value: 0.04 } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GRAIN_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.grainFS = new FullScreen(this.grainMat);
    const bloomUniforms = () => ({ tInput: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2() } });
    this.bloomPre = new THREE.ShaderMaterial({
      uniforms: { ...bloomUniforms(), uThreshold: { value: 1 }, uKnee: { value: 0.5 } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_PRE,
      depthTest: false,
      depthWrite: false,
    });
    this.bloomDown = new THREE.ShaderMaterial({ uniforms: bloomUniforms(), vertexShader: FULLSCREEN_VERT, fragmentShader: BLOOM_DOWN, depthTest: false, depthWrite: false });
    this.bloomUp = new THREE.ShaderMaterial({
      uniforms: { ...bloomUniforms(), uWeight: { value: 1 } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_UP,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.bloomFS = new FullScreen(this.bloomPre);
  }

  private makeSceneRT(samples: number) {
    // Leave depthTexture out entirely unless one is wanted: three treats an explicit undefined as a texture.
    const opts: THREE.RenderTargetOptions = { type: this.floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType, samples, depthBuffer: true };
    if (this.depth) opts.depthTexture = this.depth;
    return new THREE.WebGLRenderTarget(this.w, this.h, opts);
  }

  /** The HDR scene target (linear light, after the 'scene' slot). */
  get sceneTarget() {
    return this.sceneRT;
  }

  /** The scene's depth as a texture, for depth-aware passes. Allocated on first use. */
  get depthTexture(): THREE.DepthTexture {
    if (!this.depth) {
      this.depth = new THREE.DepthTexture(this.w, this.h);
      this.depth.type = THREE.UnsignedIntType;
      const samples = this.sceneRT.samples;
      this.sceneRT.dispose();
      this.sceneRT = this.makeSceneRT(samples);
      this.sceneRT.setSize(this.w, this.h);
    }
    return this.depth;
  }

  /** Register a pass. Returns a function that removes (and disposes) it. */
  add(pass: PostPass): () => void {
    this.passes.push(pass);
    this.sorted = false;
    pass.setSize?.(this.w, this.h);
    return () => {
      const i = this.passes.indexOf(pass);
      if (i < 0) return;
      this.passes.splice(i, 1);
      try {
        pass.dispose?.();
      } catch (err) {
        console.error(`[desert] post pass "${pass.id}" threw in dispose`, err);
      }
    };
  }

  /** Build a full-screen shader pass. Declare `uniform sampler2D tInput; uniform vec2 uRes; uniform float uTime; varying vec2 vUv;` in the shader. */
  shaderPass(o: {
    id: string;
    slot: Exclude<PostSlot, "scene">;
    fragmentShader: string;
    uniforms?: Record<string, THREE.IUniform>;
    order?: number;
    minLevel?: number;
    enabled?: boolean;
  }): ShaderPass {
    const uniforms: Record<string, THREE.IUniform> = { ...PASS_TEMPLATE_UNIFORMS(), ...(o.uniforms ?? {}) };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: FULLSCREEN_VERT, fragmentShader: o.fragmentShader, depthTest: false, depthWrite: false });
    const fs = new FullScreen(material);
    const pass: ShaderPass = {
      id: o.id,
      slot: o.slot,
      order: o.order ?? 0,
      minLevel: o.minLevel ?? 0,
      enabled: o.enabled ?? true,
      material,
      uniforms,
      render: (r, input, output, f) => {
        uniforms.tInput.value = input;
        uniforms.uTime.value = f.time;
        fs.render(r, output);
      },
      setSize: (w, h) => {
        (uniforms.uRes.value as THREE.Vector2).set(w, h);
      },
      dispose: () => {
        fs.dispose();
        material.dispose();
      },
    };
    return pass;
  }

  /** Ask for real bloom (off by default). The strongest request wins; the lowest threshold wins. 0 removes it. */
  requestBloom(id: string, strength: number, threshold = 1) {
    if (strength > 0) this.bloomReqs.set(id, { strength, threshold });
    else this.bloomReqs.delete(id);
  }

  setQuality(q: QualityBudget) {
    const prev = this.budget;
    this.budget = q;
    if (q.msaa !== prev.msaa) {
      this.sceneRT.dispose();
      this.sceneRT = this.makeSceneRT(q.msaa);
      this.sceneRT.setSize(this.w, this.h);
    }
    if (q.bloomScale !== prev.bloomScale || q.bloomLevels !== prev.bloomLevels || !q.bloom) this.disposeBloom();
  }

  /** Drawing-buffer size. */
  setSize(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.sceneRT.setSize(this.w, this.h);
    this.hdr?.forEach((rt) => rt.setSize(this.w, this.h));
    this.ldr?.forEach((rt) => rt.setSize(this.w, this.h));
    this.disposeBloom();
    (this.uniforms.uRes.value as THREE.Vector2).set(this.w, this.h);
    (this.grainMat.uniforms.uRes.value as THREE.Vector2).set(this.w, this.h);
    for (const p of this.passes) this.guard(p, () => p.setSize?.(this.w, this.h));
  }

  /** Per-frame bookkeeping after the camera is resolved: sun position and visibility, horizon line, exposure. */
  update(f: Frame) {
    const u = this.uniforms;
    const cam = this.director.camera;
    const pose = this.director.pose;
    const atm = this.atmosphere;
    const q = this.budget;
    u.uTime.value = f.time;
    u.uExposure.value = atm.exposure;
    const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
    u.uSunRadiusUV.value = atm.sun.size / (2 * tanHalf);

    // Where the sun sits on screen and whether a dune hides it, for the glow in the grade.
    const S = atm.sunDir;
    const pos = cam.position;
    const p = this.v.copy(pos).addScaledVector(S, 1000).project(cam);
    let vis = p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6 ? 1 : 0;
    if (vis) {
      for (let t = 20; t < 2600; t *= 1.18) {
        const y = pos.y + S.y * t;
        if (y < this.height(pos.x + S.x * t, pos.z + S.z * t) + 1) {
          vis = 0;
          break;
        }
      }
    }
    this.sunVis += (vis - this.sunVis) * 0.2;
    (u.uSunScreen.value as THREE.Vector3).set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, this.sunVis);

    // Screen height of the horizon, for the heat shimmer band.
    const hp = this.v.set(pos.x - Math.sin(pose.yaw) * 3000, pos.y, pos.z - Math.cos(pose.yaw) * 3000).project(cam);
    u.uHorizonY.value = Math.min(Math.max(hp.y * 0.5 + 0.5, -1), 2);
    const s = Math.min(Math.max(f.scroll.stage, 0), 3);
    u.uShimmer.value = f.reduced || !q.shimmer ? 0 : (1 + s * 0.15) * this.grade.shimmer;
    u.uSunTaps.value = q.shimmer ? 1 : 0;
    u.uSaturation.value = this.grade.saturation;
    u.uVignette.value = this.grade.vignette;
    u.uFade.value = this.grade.fade;
  }

  private guard(p: PostPass, fn: () => void) {
    try {
      fn();
    } catch (err) {
      p.enabled = false;
      if (!this.failed.has(p.id)) {
        this.failed.add(p.id);
        console.error(`[desert] post pass "${p.id}" threw and was disabled`, err);
      }
    }
  }

  private allowed(p: PostPass) {
    if (!p.enabled) return false;
    if ((p.minLevel ?? 0) > this.budget.postLevel) return false;
    try {
      return p.gate ? p.gate(this.budget) : true;
    } catch {
      return false;
    }
  }

  private collect(slots: readonly PostSlot[]) {
    const out = this.active;
    out.length = 0;
    for (const slot of slots) {
      for (const p of this.passes) if (p.slot === slot && this.allowed(p)) out.push(p);
    }
    return out;
  }

  private target(kind: "hdr" | "ldr", i: 0 | 1) {
    if (kind === "hdr") {
      if (!this.hdr) {
        const o = { type: this.floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false };
        this.hdr = [new THREE.WebGLRenderTarget(this.w, this.h, o), new THREE.WebGLRenderTarget(this.w, this.h, o)];
      }
      return this.hdr[i];
    }
    if (!this.ldr) {
      const o = { type: THREE.UnsignedByteType, depthBuffer: false };
      this.ldr = [new THREE.WebGLRenderTarget(this.w, this.h, o), new THREE.WebGLRenderTarget(this.w, this.h, o)];
    }
    return this.ldr[i];
  }

  render(scene: THREE.Scene, camera: THREE.Camera, f: Frame) {
    const r = this.renderer;
    if (!this.sorted) {
      this.passes.sort((a, b) => POST_SLOTS.indexOf(a.slot) - POST_SLOTS.indexOf(b.slot) || (a.order ?? 0) - (b.order ?? 0));
      this.sorted = true;
    }
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const scenePasses = this.collect(["scene"]);
    if (scenePasses.length) {
      const auto = r.autoClear;
      r.autoClear = false;
      for (const p of scenePasses) this.guard(p, () => p.render(r, null, this.sceneRT, f));
      r.autoClear = auto;
    }

    let src: THREE.Texture = this.sceneRT.texture;
    const hdrPasses = this.collect(HDR_SLOTS);
    let ping: 0 | 1 = 0;
    for (const p of hdrPasses) {
      const dst = this.target("hdr", ping);
      let ok = true;
      this.guard(p, () => {
        p.render(r, src, dst, f);
        ok = p.enabled;
      });
      if (ok) {
        src = dst.texture;
        ping = ping === 0 ? 1 : 0;
      }
    }
    if (!hdrPasses.length && this.hdr && f.index % 600 === 0) {
      this.hdr.forEach((rt) => rt.dispose());
      this.hdr = null;
    }

    this.renderBloom(src);
    this.uniforms.tScene.value = src;

    const ldrPasses = this.collect(LDR_SLOTS);
    const grain = 0.04 * this.grade.grain;
    if (!ldrPasses.length) {
      this.uniforms.uGrain.value = grain;
      this.gradeFS.render(r, null);
      if (this.ldr && f.index % 600 === 0) {
        this.ldr.forEach((rt) => rt.dispose());
        this.ldr = null;
      }
      return;
    }
    this.uniforms.uGrain.value = 0;
    let lp: 0 | 1 = 0;
    let dst = this.target("ldr", lp);
    this.gradeFS.render(r, dst);
    let tex = dst.texture;
    for (const p of ldrPasses) {
      lp = lp === 0 ? 1 : 0;
      dst = this.target("ldr", lp);
      let ok = true;
      this.guard(p, () => {
        p.render(r, tex, dst, f);
        ok = p.enabled;
      });
      if (ok) tex = dst.texture;
      else lp = lp === 0 ? 1 : 0;
    }
    const gu = this.grainMat.uniforms;
    gu.tInput.value = tex;
    gu.uTime.value = f.time;
    gu.uGrain.value = grain;
    this.grainFS.render(r, null);
  }

  private renderBloom(src: THREE.Texture) {
    const q = this.budget;
    let strength = 0;
    let threshold = Infinity;
    for (const b of this.bloomReqs.values()) {
      strength = Math.max(strength, b.strength);
      threshold = Math.min(threshold, b.threshold);
    }
    if (!q.bloom || strength <= 0) {
      this.uniforms.uBloom.value = 0;
      this.uniforms.tBloom.value = this.blank;
      return;
    }
    const r = this.renderer;
    if (!this.bloomMips.length) {
      let w = Math.max(1, Math.round(this.w * q.bloomScale));
      let h = Math.max(1, Math.round(this.h * q.bloomScale));
      for (let i = 0; i < q.bloomLevels; i++) {
        this.bloomMips.push(new THREE.WebGLRenderTarget(w, h, { type: this.floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false }));
        w = Math.max(1, w >> 1);
        h = Math.max(1, h >> 1);
      }
    }
    const mips = this.bloomMips;
    const pre = this.bloomPre.uniforms;
    pre.tInput.value = src;
    (pre.uTexel.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
    pre.uThreshold.value = threshold;
    this.bloomFS.material = this.bloomPre;
    this.bloomFS.render(r, mips[0]);
    this.bloomFS.material = this.bloomDown;
    const du = this.bloomDown.uniforms;
    for (let i = 1; i < mips.length; i++) {
      du.tInput.value = mips[i - 1].texture;
      (du.uTexel.value as THREE.Vector2).set(1 / mips[i - 1].width, 1 / mips[i - 1].height);
      this.bloomFS.render(r, mips[i]);
    }
    this.bloomFS.material = this.bloomUp;
    const uu = this.bloomUp.uniforms;
    const auto = r.autoClear;
    r.autoClear = false;
    for (let i = mips.length - 1; i > 0; i--) {
      uu.tInput.value = mips[i].texture;
      (uu.uTexel.value as THREE.Vector2).set(0.5 / mips[i].width, 0.5 / mips[i].height);
      uu.uWeight.value = 1;
      this.bloomFS.render(r, mips[i - 1]);
    }
    r.autoClear = auto;
    this.uniforms.tBloom.value = mips[0].texture;
    this.uniforms.uBloom.value = strength / Math.max(1, mips.length * 0.5);
  }

  private disposeBloom() {
    for (const m of this.bloomMips) m.dispose();
    this.bloomMips = [];
  }

  dispose() {
    for (const p of this.passes.slice()) {
      try {
        p.dispose?.();
      } catch {
        /* a lane's pass failed to clean up; carry on */
      }
    }
    this.passes = [];
    this.sceneRT.dispose();
    this.depth?.dispose();
    this.hdr?.forEach((rt) => rt.dispose());
    this.ldr?.forEach((rt) => rt.dispose());
    this.disposeBloom();
    this.gradeFS.dispose();
    this.gradeMat.dispose();
    this.grainFS.dispose();
    this.grainMat.dispose();
    this.bloomFS.dispose();
    this.bloomPre.dispose();
    this.bloomDown.dispose();
    this.bloomUp.dispose();
    this.blank.dispose();
  }
}
