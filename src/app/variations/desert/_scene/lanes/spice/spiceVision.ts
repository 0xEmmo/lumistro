import * as THREE from "three";
import { clamp } from "../../common";
import { byTier } from "../../core/quality";
import type { ShaderPass } from "../../core/post";
import type { Ctx, Frame, QualityBudget, System } from "../../core/types";
import { StackWriting } from "./stackWriting";
import { readStackWords, SPICE_WORDS_ATTR } from "./words";
import { installSpiceDebug } from "./debug";

/*
 * #6 Spice vision. Hold Space (f.input.space) or the on-screen control (bus.spiceHold):
 * - trance ramps 0 → 1 over ~0.6 s (atmosphere.trance, mirrored to bus.trance) and time slows to 0.3×;
 * - a 'spiceVision' HDR pass: blue/orange split grade, chromatic aberration, a time-smear at the edges, a soft radial
 *   glow and a shockwave on the press; swirling spice motes drawn into the same pass;
 * - the hidden layer: the tech stack written as light into the dunes (StackWriting);
 * - emits spiceVisionOn / spiceVisionOff, and asks for bloom while it lasts.
 */

const FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uRes;
uniform float uTime;
uniform float uTrance;
uniform float uOnset;
uniform float uBeat;
uniform float uExposure;
uniform float uBlur;
varying vec2 vUv;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Split grade: shadows sink to deep blue, highlights burn to spice orange; luminance is kept (with more contrast).
vec3 duo(vec3 c) {
  float L = dot(c, LUMA);
  // Map around this scene's own middle grey, so the sky and the lit faces burn orange and the shade sinks blue.
  float key = 0.42 / max(uExposure, 0.2);
  float l = L / (L + key);
  vec3 abyss = vec3(0.003, 0.008, 0.045);
  vec3 deep = vec3(0.016, 0.06, 0.36);
  vec3 elec = vec3(0.1, 0.38, 1.0);
  vec3 ember = vec3(0.9, 0.22, 0.05);
  vec3 amber = vec3(1.0, 0.44, 0.07);
  vec3 hot = vec3(1.0, 0.78, 0.48);
  vec3 r = mix(abyss, deep, smoothstep(0.0, 0.14, l));
  r = mix(r, elec, smoothstep(0.12, 0.32, l));
  r = mix(r, ember, smoothstep(0.34, 0.46, l));
  r = mix(r, amber, smoothstep(0.46, 0.66, l));
  r = mix(r, hot, smoothstep(0.82, 0.98, l));
  float rl = max(dot(r, LUMA), 1e-4);
  // Deeper shadows, mids pulled down a touch, highlights kept: the world goes dark so the light in it can burn.
  float Lc = L * mix(0.42, 0.95, smoothstep(0.12, 0.6, l));
  return r / rl * Lc;
}

vec3 tap(vec2 uv, vec2 ca) {
  return vec3(texture2D(tInput, uv + ca).r, texture2D(tInput, uv).g, texture2D(tInput, uv - ca).b);
}

void main() {
  float t = uTrance;
  float aspect = uRes.x / uRes.y;
  vec2 uv = vUv;
  vec2 c = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(c);
  vec2 dir = c / max(r, 1e-4);

  // The press sends a ring through the world.
  float ringR = uOnset * 1.5;
  float ring = uOnset >= 0.0 ? exp(-pow((r - ringR) / 0.07, 2.0)) * exp(-uOnset * 2.4) : 0.0;
  uv -= dir / vec2(aspect, 1.0) * ring * 0.03;

  // A slow breathing pull toward the centre.
  float breath = 0.5 + 0.5 * sin(uBeat);
  uv = 0.5 + (uv - 0.5) * (1.0 - t * (0.014 + 0.01 * breath) * r);

  // Colour fringes grow toward the edges.
  vec2 ca = (uv - 0.5) * t * (0.003 + 0.016 * r * r);
  vec3 col = tap(uv, ca);

  // Time smears at the edges: a radial blur toward the centre.
  float bw = uBlur * t * smoothstep(0.55, 1.15, r);
  if (bw > 0.01) {
    vec3 acc = col;
    for (int i = 1; i <= 5; i++) {
      float k = float(i) / 5.0;
      acc += tap(uv - (uv - 0.5) * k * 0.045 * bw, ca * (1.0 + k));
    }
    col = mix(col, acc / 6.0, clamp(bw * 1.4, 0.0, 1.0));
  }

  vec3 outc = mix(col, duo(col), t);

  // Soft radial glow: warm at the heart of the view, a cold rim at the edges.
  float glow = exp(-r * r * 2.6);
  outc += vec3(1.0, 0.36, 0.06) * glow * t * (0.035 + 0.035 * breath) / max(uExposure, 0.2);
  outc = mix(outc, outc * vec3(0.32, 0.5, 1.2), smoothstep(0.6, 1.3, r) * t * 0.75);
  outc += vec3(0.35, 0.62, 1.0) * ring * 0.5 * t / max(uExposure, 0.2);

  gl_FragColor = vec4(outc, 1.0);
}
`;

const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uT;
uniform float uTrance;
uniform float uAspect;
uniform float uPx;
varying vec3 vCol;
varying vec2 vTan;
varying float vA;
void main() {
  float layer = fract(aSeed.w * 7.31);
  float span = sqrt(uAspect * uAspect + 1.0);
  // Each mote spirals slowly inward and wraps; fade at the ends of its spiral so nothing pops.
  float s = fract(aSeed.x + uT * (0.012 + 0.02 * aSeed.z));
  float r = mix(span * 1.02, 0.06, s);
  float w = (0.22 + 0.55 * aSeed.z) * (0.55 + 0.9 * layer) / (0.3 + r);
  float a = aSeed.y * 6.2831853 + uT * w + s * 3.0;
  vec2 p = vec2(cos(a), sin(a)) * r;
  p += 0.035 * vec2(sin(uT * 0.7 + aSeed.y * 40.0), cos(uT * 0.6 + aSeed.x * 30.0));
  vTan = normalize(vec2(-sin(a), cos(a)) + vec2(cos(a), sin(a)) * 0.18);
  float tw = 0.5 + 0.5 * sin(uT * (2.0 + 5.0 * aSeed.z) + aSeed.w * 60.0);
  tw = tw * tw * tw;
  float appear = smoothstep(aSeed.z * 0.55, aSeed.z * 0.55 + 0.3, uTrance);
  vA = appear * smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.86, s) * (0.35 + 0.65 * tw);
  bool cold = fract(aSeed.w * 3.17) > 0.78;
  vCol = cold ? vec3(0.35, 0.75, 1.6) : vec3(1.9, 0.72, 0.16);
  vCol *= mix(0.7, 2.2, layer) * (1.0 + 2.5 * tw * step(0.85, fract(aSeed.y * 9.1)));
  gl_PointSize = (2.5 + 7.0 * layer) * uPx * (0.7 + 0.5 * tw);
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);
}
`;

const MOTE_FRAG = /* glsl */ `
varying vec3 vCol;
varying vec2 vTan;
varying float vA;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  vec2 tn = vec2(vTan.x, -vTan.y);
  float along = dot(q, tn);
  float across = dot(q, vec2(-tn.y, tn.x));
  float a = exp(-(along * along) / 0.03 - (across * across) / 0.0045) * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol * a, a);
}
`;

const editable = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && !!el.tagName && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

export class SpiceVisionSystem implements System {
  readonly name = "spiceVision";
  private ctx!: Ctx;
  private pass: ShaderPass | null = null;
  private removePass: (() => void) | null = null;
  private writing: StackWriting | null = null;
  private motesScene = new THREE.Scene();
  private motesCam = new THREE.Camera();
  private motesGeo: THREE.BufferGeometry | null = null;
  private motesMat: THREE.ShaderMaterial | null = null;
  private motes: THREE.Points | null = null;
  private held = false;
  private lin = 0;
  private trance = 0;
  private onset = -1;
  private beat = 0;
  private moteT = 0;
  private wordsTried = false;
  /** The on-screen control, when mounted, owns the Space key (it knows when Space belongs to a focused button). */
  private control: Element | null = null;
  private unsubs: (() => void)[] = [];

  /** Stack-writing counters, for the lab. */
  get stats() {
    return { trance: this.trance, wordsTried: this.wordsTried, control: !!this.control, writing: this.writing?.stats ?? null };
  }

  /** The current trance (0..1), for anything in the scene that wants to react. */
  get amount() {
    return this.trance;
  }

  init(ctx: Ctx) {
    this.ctx = ctx;
    const uniforms: Record<string, THREE.IUniform> = {
      uTrance: { value: 0 },
      uOnset: { value: -1 },
      uBeat: { value: 0 },
      uExposure: { value: 1 },
      uBlur: { value: 1 },
    };
    const pass = ctx.post.shaderPass({ id: "spiceVision", slot: "spiceVision", fragmentShader: FRAG, uniforms, enabled: false });
    const draw = pass.render;
    pass.render = (r, input, output, f) => {
      draw(r, input, output, f);
      this.drawMotes(r, output);
    };
    this.pass = pass;
    this.removePass = ctx.post.add(pass);
    this.buildMotes(ctx.quality.budget);
    this.setQuality(ctx.quality.budget);
    this.writing = new StackWriting(ctx);
    this.loadWords();
    this.unsubs.push(
      installSpiceDebug(ctx, () => {
        const name = ctx.dom.query<HTMLElement>("[data-sand-name]");
        return {
          tier: ctx.quality.tier,
          trance: +this.trance.toFixed(3),
          timeScale: +ctx.time.timeScale.toFixed(2),
          writing: this.writing?.stats ?? null,
          eruption: ctx.api.get("eruption")?.active ?? false,
          worm: ctx.api.get("worm")?.phase ?? null,
          nameInkHidden: name?.style.color === "transparent",
          headings: ctx.dom.queryAll("[data-sand-heading]").map((h) => `${h.id}:${h.hasAttribute("data-sand-fx") ? "masked" : "plain"}`),
        };
      }),
    );

    // Under reduced motion the loop sleeps: wake it for one static frame whenever the hold changes.
    if (ctx.reduced) {
      const wake = () => ctx.requestFrame();
      const key = (e: KeyboardEvent) => {
        if (e.code === "Space" && !e.repeat && !editable(e.target)) requestAnimationFrame(wake);
      };
      window.addEventListener("keydown", key);
      window.addEventListener("keyup", key);
      this.unsubs.push(ctx.bus.spiceHold.subscribe(wake), () => {
        window.removeEventListener("keydown", key);
        window.removeEventListener("keyup", key);
      });
    }
  }

  private findControl() {
    this.control = (this.ctx.dom.root ?? document).querySelector(`[${SPICE_WORDS_ATTR}]`);
  }

  private loadWords() {
    this.findControl();
    const words = readStackWords(this.ctx.dom.root);
    if (words.length) void this.writing?.setWords(words);
    this.wordsTried = words.length > 0;
  }

  private buildMotes(q: QualityBudget) {
    if (this.motes) {
      this.motesScene.remove(this.motes);
      this.motesGeo?.dispose();
    }
    const n = byTier(q, [160, 320, 620, 900]);
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    this.motesGeo = geo;
    if (!this.motesMat) {
      this.motesMat = new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uTrance: { value: 0 }, uAspect: { value: 1 }, uPx: { value: 1 } },
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      });
    }
    this.motes = new THREE.Points(geo, this.motesMat);
    this.motes.frustumCulled = false;
    this.motesScene.add(this.motes);
  }

  private drawMotes(r: THREE.WebGLRenderer, output: THREE.WebGLRenderTarget | null) {
    if (!this.motesMat || this.trance < 0.01) return;
    const u = this.motesMat.uniforms;
    const w = Math.max(1, this.ctx.canvas.clientWidth);
    const h = Math.max(1, this.ctx.canvas.clientHeight);
    const bw = output ? output.width : w;
    u.uAspect.value = w / h;
    u.uPx.value = bw / w;
    u.uT.value = this.moteT;
    u.uTrance.value = this.trance;
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(output);
    r.render(this.motesScene, this.motesCam);
    r.autoClear = auto;
  }

  setQuality(q: QualityBudget) {
    if (this.pass) this.pass.uniforms.uBlur.value = q.postLevel >= 1 ? 1 : 0;
    if (this.motesGeo && this.motesGeo.getAttribute("aSeed").count !== byTier(q, [160, 320, 620, 900])) this.buildMotes(q);
  }

  update(f: Frame) {
    const ctx = this.ctx;
    if ((f.index & 63) === 0) {
      this.findControl();
      // The control (which carries the words) mounts after the scene first draws: pick them up as soon as it does.
      if (!this.wordsTried) this.loadWords();
    }
    const hold = ctx.bus.spiceHold.value || (f.input.space && !this.control?.isConnected);
    if (hold !== this.held) {
      this.held = hold;
      if (hold) {
        if (!this.wordsTried) this.loadWords();
        this.onset = 0;
        this.writing?.begin();
        ctx.events.emit("spiceVisionOn");
      } else {
        ctx.events.emit("spiceVisionOff");
      }
    }
    const want = hold ? 1 : 0;
    if (f.reduced) this.lin = want;
    else this.lin = clamp(this.lin + clamp(want - this.lin, -f.realDt / 0.45, f.realDt / 0.6), 0, 1);
    const tr = this.lin * this.lin * (3 - 2 * this.lin);
    this.trance = tr;
    if (this.onset >= 0) {
      this.onset += f.realDt;
      if (this.onset > 3) this.onset = -1;
    }
    this.beat += f.realDt * 2.2;
    this.moteT += f.realDt * (0.55 + 0.45 * tr);

    const atm = ctx.atmosphere;
    atm.trance = tr;
    if (tr > 0.001) atm.spiceBoost = Math.max(atm.spiceBoost, 0.85 * tr);
    ctx.time.setScale("spiceVision", 1 - 0.7 * tr);
    ctx.post.requestBloom("spiceVision", tr > 0.001 ? 0.6 * tr : 0, 0.85);

    if (this.pass) {
      this.pass.enabled = tr > 0.001;
      const u = this.pass.uniforms;
      u.uTrance.value = tr;
      u.uOnset.value = f.reduced ? -1 : this.onset;
      u.uBeat.value = this.beat;
      u.uExposure.value = Math.max(0.2, atm.exposure);
    }
    this.writing?.update(f, tr);
  }

  dispose() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    const ctx = this.ctx;
    if (!ctx) return;
    this.removePass?.();
    this.removePass = null;
    this.pass = null;
    ctx.time.clearScale("spiceVision");
    ctx.post.requestBloom("spiceVision", 0);
    ctx.atmosphere.trance = 0;
    this.writing?.dispose();
    this.writing = null;
    if (this.motes) this.motesScene.remove(this.motes);
    this.motesGeo?.dispose();
    this.motesMat?.dispose();
    this.motes = null;
  }
}
