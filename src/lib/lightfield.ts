/**
 * Light field: a long-exposure photograph you can touch.
 *
 * Thousands of points of light are sampled from text drawn on an offscreen
 * canvas. Each frame the CPU moves them (a spring home, a push from the
 * pointer, and once the page scrolls, a flow along a curving road). The GPU
 * draws them as soft additive sprites into a texture that is faded rather than
 * cleared, which is what leaves the trails.
 */

type Options = {
  canvas: HTMLCanvasElement;
  lines: string[];
  fontFamily: string;
  background: [number, number, number];
  onReady?: () => void;
};

const VERT_POINTS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aData; // x, y (css px), speed, kind
uniform vec2 uView;
uniform float uDpr;
uniform float uSize;
out float vSpeed;
out float vKind;
void main() {
  vec2 clip = (aData.xy / uView) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vSpeed = aData.z;
  vKind = aData.w;
  gl_PointSize = uSize * uDpr * (1.0 + min(aData.z, 14.0) * 0.06);
}`;

const FRAG_POINTS = `#version 300 es
precision highp float;
in float vSpeed;
in float vKind;
uniform float uGain;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = dot(p, p);
  float core = exp(-d * 60.0);
  float halo = exp(-d * 12.0) * 0.45;
  float heat = clamp(vSpeed / 9.0, 0.0, 1.0);
  vec3 head = mix(vec3(1.0, 0.9, 0.68), vec3(1.0, 0.74, 0.08), heat);
  vec3 tail = mix(vec3(1.0, 0.55, 0.45), vec3(1.0, 0.24, 0.17), heat);
  vec3 col = mix(head, tail, step(0.5, vKind));
  float a = (core + halo) * uGain;
  outColor = vec4(col * a, a);
}`;

const VERT_QUAD = `#version 300 es
precision highp float;
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = P[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG_FADE = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPrev;
uniform float uDecay;
out vec4 outColor;
void main() {
  vec4 c = texture(uPrev, vUv);
  // Multiply, then subtract a sliver so 8-bit values reach true black.
  outColor = max(c * uDecay - vec4(1.6 / 255.0), 0.0);
}`;

const FRAG_SHOW = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec3 uBg;
uniform float uFade;
out vec4 outColor;
void main() {
  vec3 light = texture(uTex, vUv).rgb;
  // Soft shoulder so dense letters glow instead of clipping flat.
  light = 1.0 - exp(-light * 1.35);
  vec2 q = vUv - 0.5;
  float vignette = 1.0 - dot(q, q) * 0.55;
  outColor = vec4(uBg * vignette + light * uFade, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
  return s;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link");
  return p;
}

export class LightField {
  private gl: WebGL2RenderingContext;
  private opts: Options;
  private progPoints: WebGLProgram;
  private progFade: WebGLProgram;
  private progShow: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private quadVao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private targets: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
  private cur = 0;

  private w = 0;
  private h = 0;
  private dpr = 1;
  private n = 0;
  private px = new Float32Array(0);
  private py = new Float32Array(0);
  private vx = new Float32Array(0);
  private vy = new Float32Array(0);
  private hx = new Float32Array(0);
  private hy = new Float32Array(0);
  private seed = new Float32Array(0);
  private kind = new Float32Array(0);
  private amb = new Uint8Array(0);
  private restRoad = 0;
  private data = new Float32Array(0);

  private pointer = { x: -9999, y: -9999, vx: 0, vy: 0, energy: 0 };
  private release = 0;
  private releaseTarget = 0;
  private visible = 1;
  private t0 = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private disposed = false;

  constructor(opts: Options) {
    const gl = opts.canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.opts = opts;
    this.progPoints = program(gl, VERT_POINTS, FRAG_POINTS);
    this.progFade = program(gl, VERT_QUAD, FRAG_FADE);
    this.progShow = program(gl, VERT_QUAD, FRAG_SHOW);

    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    this.quadVao = gl.createVertexArray()!;
  }

  /** Size to the canvas's CSS box and rebuild the letters. */
  resize() {
    const rect = this.opts.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const mobile = w < 760;
    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
    const firstRun = this.n === 0;
    if (!firstRun && w === this.w && Math.abs(h - this.h) < 120) return; // ignore mobile URL-bar jitter
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.opts.canvas.width = Math.round(w * dpr);
    this.opts.canvas.height = Math.round(h * dpr);
    this.allocTargets();
    this.sample(mobile ? 5200 : 9500, firstRun);
  }

  private allocTargets() {
    const gl = this.gl;
    for (const t of this.targets) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    this.targets = [0, 1].map(() => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.opts.canvas.width, this.opts.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fbo };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Where the letters sit, in CSS px, so the page can align text around them. */
  layout = { top: 0, bottom: 0, left: 0 };

  private sample(target: number, intro: boolean) {
    const { w, h } = this;
    const lines = this.opts.lines;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    const pad = Math.max(20, w * 0.045);
    const mobile = w < 760;
    // Canvas text ignores the font's width axis in most engines, so condense by
    // drawing narrower instead. Under thousands of particles the difference is invisible.
    const squeeze = mobile ? 0.6 : 0.82;
    const setFont = (px: number) => {
      ctx.font = `800 ${px}px ${this.opts.fontFamily}`;
    };
    const lh = 0.84;

    // Fit the widest line to the width, then cap by height.
    let size = 100;
    setFont(size);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width)) * squeeze;
    size = Math.floor(((w - pad * 2) / widest) * 100);
    size = Math.min(size, (h * (mobile ? 0.52 : 0.62)) / (lines.length * lh));
    setFont(size);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    const block = size * lh * lines.length;
    const top = mobile ? h * 0.2 : (h - block) * 0.42;
    ctx.save();
    ctx.translate(pad - size * 0.03 * squeeze, 0);
    ctx.scale(squeeze, 1);
    lines.forEach((line, i) => ctx.fillText(line, 0, top + size * 0.8 + i * size * lh));
    ctx.restore();
    this.layout = { top, bottom: top + block, left: pad };

    const img = ctx.getImageData(0, 0, w, h).data;
    let filled = 0;
    for (let i = 3; i < img.length; i += 16) if (img[i] > 128) filled++;
    filled *= 4;
    const step = Math.max(1.6, Math.sqrt(filled / target));

    const hx: number[] = [];
    const hy: number[] = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const jx = x + (Math.random() - 0.5) * step;
        const jy = y + (Math.random() - 0.5) * step;
        const ix = Math.min(w - 1, Math.max(0, jx | 0));
        const iy = Math.min(h - 1, Math.max(0, jy | 0));
        if (img[(iy * w + ix) * 4 + 3] > 128) {
          hx.push(jx);
          hy.push(jy);
        }
      }
    }

    // Ambient motes so the road has traffic beyond the letters.
    const ambient = Math.round(hx.length * 0.22);
    this.restRoad = top + block + (h - top - block) * (mobile ? 0.18 : 0.14);
    const n = hx.length + ambient;
    this.n = n;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.hx = new Float32Array(n);
    this.hy = new Float32Array(n);
    this.seed = new Float32Array(n);
    this.kind = new Float32Array(n);
    this.amb = new Uint8Array(n);
    this.data = new Float32Array(n * 4);

    for (let i = 0; i < n; i++) {
      const isLetter = i < hx.length;
      this.hx[i] = isLetter ? hx[i] : Math.random() * w;
      this.hy[i] = isLetter ? hy[i] : this.restRoad + (Math.random() - 0.5) * h * 0.06;
      this.amb[i] = isLetter ? 0 : 1;
      this.seed[i] = Math.random();
      this.kind[i] = isLetter ? (Math.random() < 0.12 ? 1 : 0) : Math.random() < 0.45 ? 1 : 0;
      if (!isLetter) {
        // Traffic is already moving when the page opens.
        this.px[i] = Math.random() * w;
        this.py[i] = this.hy[i];
        this.vx[i] = (this.kind[i] > 0.5 ? -1 : 1) * (3 + Math.random() * 6);
      } else if (intro) {
        // Arrive from the left as a stream of headlights.
        this.px[i] = -Math.random() * w * 0.9 - 40;
        this.py[i] = this.hy[i] + (Math.random() - 0.5) * h * 0.25;
        this.vx[i] = 10 + Math.random() * 14;
        this.vy[i] = 0;
      } else {
        this.px[i] = this.hx[i];
        this.py[i] = this.hy[i];
      }
    }
    if (intro) this.t0 = performance.now();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, this.data.byteLength, this.gl.DYNAMIC_DRAW);
    this.opts.onReady?.();
  }

  setPointer(x: number, y: number) {
    const p = this.pointer;
    if (p.x > -9000) {
      p.vx = p.vx * 0.5 + (x - p.x) * 0.5;
      p.vy = p.vy * 0.5 + (y - p.y) * 0.5;
    }
    p.x = x;
    p.y = y;
    p.energy = 1;
  }

  clearPointer() {
    this.pointer.x = -9999;
    this.pointer.y = -9999;
  }

  /** 0 = letters formed, 1 = fully released into traffic. */
  setRelease(v: number) {
    this.releaseTarget = Math.min(1, Math.max(0, v));
  }

  /** Dims the light as the hero scrolls away. */
  setVisibility(v: number) {
    this.visible = v;
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frame(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private step(dt: number, now: number) {
    const { w, h, n, px, py, vx, vy, hx, hy, seed, kind, amb, data, pointer } = this;
    this.release += (this.releaseTarget - this.release) * Math.min(1, 0.08 * dt);
    const r = this.release;
    const introT = Math.min(1, (now - this.t0) / 1800);
    const settle = introT < 1 ? 0.004 + introT * 0.012 : 0.016;
    const spring = settle * (1 - r) * (1 - r);
    const damp = Math.pow(introT < 1 ? 0.9 : 0.86 + r * 0.11, dt);
    const dampAmbient = Math.pow(0.97, dt);
    const R = Math.max(90, Math.min(w, h) * 0.16);
    const R2 = R * R;
    const pe = pointer.energy;
    // The road sits in the gap under the name, then swings up and widens on release.
    const roadMid = this.restRoad + (h * 0.72 - this.restRoad) * r;
    const roadAmp = h * (0.022 + 0.06 * r);
    const spread = 0.045 + 0.11 * r;
    const shimmer = now * 0.0021;
    const k = (Math.PI * 1.35) / w;
    const phase = now * 0.00012;

    for (let i = 0; i < n; i++) {
      let x = px[i];
      const y = py[i];
      const ambient = amb[i] === 1;
      const flow = ambient ? 1 : r;
      let ax = ambient ? 0 : (hx[i] - x) * spring + Math.sin(shimmer + seed[i] * 40) * 0.025 * (1 - r);
      let ay = ambient ? 0 : (hy[i] - y) * spring + Math.cos(shimmer * 1.3 + seed[i] * 31) * 0.025 * (1 - r);

      if (flow > 0.001) {
        // Lanes: headlights run right on the upper carriageway, taillights left below.
        const dir = kind[i] > 0.5 ? -1 : 1;
        const lane = (seed[i] - 0.5) * h * spread + (dir > 0 ? -1 : 1) * h * spread * 0.38;
        const roadY = roadMid + Math.sin(x * k + phase) * roadAmp + lane;
        const speed = (3 + seed[i] * 7) * dir;
        ax += (speed - vx[i]) * 0.05 * flow;
        ay += (roadY - y) * (ambient ? 0.02 : 0.004 * r * r);
        if (ambient || r > 0.25) {
          if (x > w + 30 && dir > 0) x = px[i] = -30;
          else if (x < -30 && dir < 0) x = px[i] = w + 30;
        }
      }

      if (pe > 0.01) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2) {
          const d = Math.sqrt(d2) + 0.001;
          const f = (1 - d / R) * pe;
          ax += (dx / d) * f * 2.6 + pointer.vx * f * 0.22;
          ay += (dy / d) * f * 2.6 + pointer.vy * f * 0.22;
        }
      }

      const dmp = ambient ? dampAmbient : damp;
      vx[i] = (vx[i] + ax * dt) * dmp;
      vy[i] = (vy[i] + ay * dt) * dmp;
      px[i] = x + vx[i] * dt;
      py[i] = y + vy[i] * dt;

      const o = i * 4;
      data[o] = px[i];
      data[o + 1] = py[i];
      data[o + 2] = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      data[o + 3] = kind[i];
    }

    pointer.energy *= Math.pow(0.96, dt);
    pointer.vx *= 0.9;
    pointer.vy *= 0.9;
  }

  private frame(now: number) {
    // rAF timestamps can precede the performance.now() taken in start(); never step backwards.
    const dt = Math.min(2.5, Math.max(0, (now - this.last) / 16.667));
    this.last = now;
    if (this.n === 0) return;
    this.step(dt, now);

    const gl = this.gl;
    const W = this.opts.canvas.width;
    const H = this.opts.canvas.height;
    const prev = this.targets[this.cur];
    const next = this.targets[1 - this.cur];
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);

    // 1. Fade the previous exposure into the next target.
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    gl.disable(gl.BLEND);
    gl.useProgram(this.progFade);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, prev.tex);
    gl.uniform1i(gl.getUniformLocation(this.progFade, "uPrev"), 0);
    const moving = Math.max(this.release, this.pointer.energy * 0.6);
    const decay = 0.86 + moving * 0.1 + (performance.now() - this.t0 < 1800 ? 0.06 : 0);
    gl.uniform1f(gl.getUniformLocation(this.progFade, "uDecay"), Math.min(0.955, decay));
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Add this frame's light.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.progPoints);
    gl.uniform2f(gl.getUniformLocation(this.progPoints, "uView"), this.w, this.h);
    gl.uniform1f(gl.getUniformLocation(this.progPoints, "uDpr"), this.dpr);
    gl.uniform1f(gl.getUniformLocation(this.progPoints, "uSize"), this.w < 760 ? 3.4 : 5.2);
    gl.uniform1f(gl.getUniformLocation(this.progPoints, "uGain"), this.w < 760 ? 0.5 : 0.42);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data);
    gl.drawArrays(gl.POINTS, 0, this.n);

    // 3. Show it over the night.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.useProgram(this.progShow);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.uniform1i(gl.getUniformLocation(this.progShow, "uTex"), 0);
    const [br, bg, bb] = this.opts.background;
    gl.uniform3f(gl.getUniformLocation(this.progShow, "uBg"), br, bg, bb);
    gl.uniform1f(gl.getUniformLocation(this.progShow, "uFade"), this.visible);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    this.cur = 1 - this.cur;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    const gl = this.gl;
    for (const t of this.targets) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.progPoints);
    gl.deleteProgram(this.progFade);
    gl.deleteProgram(this.progShow);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
