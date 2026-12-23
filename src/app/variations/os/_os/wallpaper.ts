/**
 * LumiOS live wallpaper: slow liquid light in plum, magenta and tangerine, drawn with one
 * fragment shader. It drifts with the pointer and ripples where the screen is touched.
 * Rendered below device resolution (it is soft by design) and paused whenever it is hidden.
 */

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform vec4 uRipples[6];
uniform float uLight;
uniform float uZoom;
uniform float uDim;

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

float snoise(vec2 p) {
  const float K1 = 0.366025404;
  const float K2 = 0.211324865;
  vec2 i = floor(p + (p.x + p.y) * K1);
  vec2 a = p - i + (i.x + i.y) * K2;
  float m = step(a.y, a.x);
  vec2 o = vec2(m, 1.0 - m);
  vec2 b = a - o + K2;
  vec2 c = a - 1.0 + 2.0 * K2;
  vec3 h = max(0.5 - vec3(dot(a, a), dot(b, b), dot(c, c)), 0.0);
  vec3 n = h * h * h * h * vec3(dot(a, hash2(i)), dot(b, hash2(i + o)), dot(c, hash2(i + 1.0)));
  return dot(n, vec3(70.0));
}

float fbm(vec2 p) {
  float f = 0.0;
  float amp = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) {
    f += amp * snoise(p);
    p = m * p;
    amp *= 0.5;
  }
  return f;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  vec2 p = (frag - 0.5 * uRes) / uRes.y;
  p /= uZoom;

  for (int i = 0; i < 6; i++) {
    vec4 rp = uRipples[i];
    float age = uTime - rp.z;
    if (rp.w > 0.0 && age > 0.0 && age < 2.6) {
      vec2 c = (rp.xy * uRes - 0.5 * uRes) / uRes.y / uZoom;
      vec2 d = p - c;
      float dist = length(d);
      float k = (dist - age * 0.42) * 10.0;
      float ring = exp(-k * k);
      float amp = rp.w * 0.05 * exp(-age * 1.5);
      p += (d / (dist + 0.0001)) * ring * amp * sin(dist * 42.0 - age * 10.0);
    }
  }

  p += (uPointer - 0.5) * vec2(0.22, 0.16);
  float t = uTime * 0.055;
  vec2 q = vec2(fbm(p * 1.05 + vec2(0.0, t)), fbm(p * 1.05 + vec2(5.2, 1.3) - t));
  vec2 r = vec2(
    fbm(p * 1.25 + 1.9 * q + vec2(1.7, 9.2) + t * 1.4),
    fbm(p * 1.25 + 1.9 * q + vec2(8.3, 2.8) - t * 1.1)
  );
  float f = fbm(p * 1.15 + 2.1 * r);
  float v = clamp(f * 0.95 + 0.5, 0.0, 1.0);

  vec3 deep = vec3(0.075, 0.018, 0.118);
  vec3 plum = vec3(0.165, 0.059, 0.239);
  vec3 magenta = vec3(0.886, 0.212, 0.478);
  vec3 tangerine = vec3(1.0, 0.541, 0.239);
  vec3 col = mix(deep, plum, smoothstep(0.12, 0.42, v));
  col = mix(col, magenta, smoothstep(0.44, 0.72, v));
  col = mix(col, tangerine, smoothstep(0.68, 0.94, v + 0.14 * r.y));

  vec3 l0 = vec3(0.84, 0.78, 0.94);
  vec3 l1 = vec3(0.95, 0.91, 0.99);
  vec3 l2 = vec3(1.0, 0.77, 0.87);
  vec3 l3 = vec3(1.0, 0.84, 0.7);
  vec3 lc = mix(l0, l1, smoothstep(0.12, 0.42, v));
  lc = mix(lc, l2, smoothstep(0.44, 0.72, v));
  lc = mix(lc, l3, smoothstep(0.68, 0.94, v + 0.14 * r.y));
  col = mix(col, lc, uLight);

  float sheen = pow(smoothstep(0.58, 1.0, v), 3.0);
  col += sheen * mix(vec3(0.22, 0.1, 0.04), vec3(0.06, 0.05, 0.04), uLight);

  float vig = smoothstep(0.0, 0.3, uv.y) * smoothstep(1.0, 0.72, uv.y);
  col *= mix(mix(0.7, 1.0, vig), 1.0, uLight * 0.75);
  col *= uDim;
  gl_FragColor = vec4(col, 1.0);
}
`;

export type WallpaperOptions = {
  reducedMotion: boolean;
  maxDpr: number;
  /** Called if the program fails after an asynchronous compile; the caller shows its fallback. */
  onFail?: () => void;
};

/** Software rasterisers draw this shader at a few frames per second and stall the page while compiling it. */
function isSoftwareRenderer(gl: WebGLRenderingContext) {
  let name = String(gl.getParameter(gl.RENDERER) ?? "");
  if (!name || /^webkit webgl$/i.test(name)) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (info) name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "");
  }
  return /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i.test(name);
}

type ParallelCompile = { COMPLETION_STATUS_KHR: number };

type Uniforms = {
  uRes: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uPointer: WebGLUniformLocation | null;
  uRipples: WebGLUniformLocation | null;
  uLight: WebGLUniformLocation | null;
  uZoom: WebGLUniformLocation | null;
  uDim: WebGLUniformLocation | null;
};

const LOCKED = { zoom: 1.12, dim: 0.8 };
const OPEN = { zoom: 1, dim: 1 };

export class Wallpaper {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private shaders: WebGLShader[] = [];
  private buffer: WebGLBuffer | null = null;
  private u: Uniforms | null = null;
  private ro: ResizeObserver;
  private raf = 0;
  /** While the driver compiles in the background, nothing is drawn and the CSS gradient shows. */
  private pending: ParallelCompile | null = null;
  private shown = false;
  private last = -1;
  /** Seconds of wallpaper time; starts part-way in so the first frame is already flowing. */
  private time = 12;
  private ripples = new Float32Array(24);
  private nextRipple = 0;
  private pointer = { x: 0.5, y: 0.5 };
  private pointerTo = { x: 0.5, y: 0.5 };
  private light = 0;
  private lightTo = 0;
  private zoom = LOCKED.zoom;
  private zoomTo = LOCKED.zoom;
  private dim = LOCKED.dim;
  private dimTo = LOCKED.dim;
  private paused = false;
  private hidden = false;
  private disposed = false;
  private scale: number;

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: WallpaperOptions,
  ) {
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) throw new Error("WebGL is not available");
    if (isSoftwareRenderer(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      throw new Error("Software WebGL: using the still wallpaper");
    }
    this.gl = gl;
    this.scale = Math.min(window.devicePixelRatio || 1, opts.maxDpr) * 0.6;

    const program = gl.createProgram();
    if (!program) throw new Error("Could not create a WebGL program");
    this.program = program;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Could not create a shader");
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      this.shaders.push(shader);
    }
    gl.linkProgram(program);
    // With parallel compile the status queries would block, so they wait until the driver is done.
    const parallel = gl.getExtension("KHR_parallel_shader_compile") as ParallelCompile | null;
    if (parallel) this.pending = parallel;
    else if (!this.finishSetup()) throw new Error("Wallpaper shader failed to build");

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    document.addEventListener("visibilitychange", this.onVisibility);
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.resize();
  }

  /** Checks the compiled program and binds its inputs. Returns false if it did not build. */
  private finishSetup() {
    const gl = this.gl;
    const program = this.program;
    const built =
      this.shaders.every((s) => gl.getShaderParameter(s, gl.COMPILE_STATUS)) &&
      gl.getProgramParameter(program, gl.LINK_STATUS);
    if (!built) return false;
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    if (!buffer) return false;
    this.buffer = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {
      uRes: gl.getUniformLocation(program, "uRes"),
      uTime: gl.getUniformLocation(program, "uTime"),
      uPointer: gl.getUniformLocation(program, "uPointer"),
      uRipples: gl.getUniformLocation(program, "uRipples"),
      uLight: gl.getUniformLocation(program, "uLight"),
      uZoom: gl.getUniformLocation(program, "uZoom"),
      uDim: gl.getUniformLocation(program, "uDim"),
    };
    return true;
  }

  private poll = () => {
    this.raf = 0;
    const pending = this.pending;
    if (this.disposed || !pending) return;
    if (!this.gl.getProgramParameter(this.program, pending.COMPLETION_STATUS_KHR)) {
      this.raf = requestAnimationFrame(this.poll);
      return;
    }
    this.pending = null;
    if (!this.finishSetup()) {
      this.dispose();
      this.opts.onFail?.();
      return;
    }
    this.kick();
  };

  /** Pointer position in 0..1 of the wallpaper box, y measured from the top. */
  setPointer(x: number, y: number) {
    this.pointerTo.x = x;
    this.pointerTo.y = 1 - y;
  }

  ripple(x: number, y: number, strength = 1) {
    if (this.opts.reducedMotion) return;
    const i = (this.nextRipple++ % 6) * 4;
    this.ripples[i] = x;
    this.ripples[i + 1] = 1 - y;
    this.ripples[i + 2] = this.time;
    this.ripples[i + 3] = strength;
    this.kick();
  }

  setLight(on: boolean) {
    this.lightTo = on ? 1 : 0;
    if (this.opts.reducedMotion) this.light = this.lightTo;
    this.kick();
  }

  setLocked(locked: boolean, immediate = false) {
    const target = locked ? LOCKED : OPEN;
    this.zoomTo = target.zoom;
    this.dimTo = target.dim;
    if (immediate || this.opts.reducedMotion) {
      this.zoom = this.zoomTo;
      this.dim = this.dimTo;
    }
    this.kick();
  }

  /** Stop drawing while something opaque covers the whole wallpaper. */
  setPaused(paused: boolean) {
    this.paused = paused;
    this.kick();
  }

  start() {
    this.kick();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    const gl = this.gl;
    if (this.buffer) gl.deleteBuffer(this.buffer);
    for (const s of this.shaders) {
      gl.detachShader(this.program, s);
      gl.deleteShader(s);
    }
    gl.deleteProgram(this.program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private onVisibility = () => {
    this.hidden = document.visibilityState === "hidden";
    this.kick();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    delete this.canvas.dataset.ready;
  };

  private running() {
    return !this.disposed && !this.paused && !this.hidden && !this.opts.reducedMotion;
  }

  /** Start the loop if it should run, or draw one still frame when motion is reduced. */
  private kick() {
    if (this.disposed) return;
    if (this.pending) {
      if (!this.raf) this.raf = requestAnimationFrame(this.poll);
      return;
    }
    if (this.running()) {
      if (!this.raf) {
        this.last = -1;
        this.raf = requestAnimationFrame(this.frame);
      }
    } else if (this.opts.reducedMotion && !this.hidden) {
      this.pointer = { ...this.pointerTo };
      this.light = this.lightTo;
      this.zoom = this.zoomTo;
      this.dim = this.dimTo;
      this.draw();
    }
  }

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * this.scale));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * this.scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }
    if (this.pending) return;
    if (!this.running()) this.kick();
    else this.draw();
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.running()) return;
    const dt = this.last < 0 ? 0 : Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    const kp = 1 - Math.exp(-dt * 2.6);
    this.pointer.x += (this.pointerTo.x - this.pointer.x) * kp;
    this.pointer.y += (this.pointerTo.y - this.pointer.y) * kp;
    const kl = 1 - Math.exp(-dt * 3);
    this.light += (this.lightTo - this.light) * kl;
    const kz = 1 - Math.exp(-dt * 3.6);
    this.zoom += (this.zoomTo - this.zoom) * kz;
    this.dim += (this.dimTo - this.dim) * kz;
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw() {
    const gl = this.gl;
    const u = this.u;
    if (!u || this.pending) return;
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform2f(u.uPointer, this.pointer.x, this.pointer.y);
    gl.uniform4fv(u.uRipples, this.ripples);
    gl.uniform1f(u.uLight, this.light);
    gl.uniform1f(u.uZoom, this.zoom);
    gl.uniform1f(u.uDim, this.dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!this.shown) {
      // The canvas fades in over the CSS gradient once it holds a real frame.
      this.shown = true;
      this.canvas.dataset.ready = "";
    }
  }
}
