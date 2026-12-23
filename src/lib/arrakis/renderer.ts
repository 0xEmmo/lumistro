import { engine } from "./engine";
import { FRAG, VERT } from "./shaders";

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Unable to create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "compile failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

export type DesertRenderer = {
  resize: () => void;
  draw: () => void;
  destroy: () => void;
  backend: "webgl2" | "canvas2d";
};

export function createWebGLRenderer(canvas: HTMLCanvasElement): DesertRenderer {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("WebGL2 unavailable");

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!program) throw new Error("Unable to create program");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "link failed");
  }

  const uResolution = gl.getUniformLocation(program, "u_resolution");
  const uTime = gl.getUniformLocation(program, "u_time");
  const uPointer = gl.getUniformLocation(program, "u_pointer");
  const uScroll = gl.getUniformLocation(program, "u_scroll");
  const uShocks = gl.getUniformLocation(program, "u_shocks");
  const uWormsign = gl.getUniformLocation(program, "u_wormsign");
  const uFlash = gl.getUniformLocation(program, "u_flash");
  const uWind = gl.getUniformLocation(program, "u_wind");

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const draw = () => {
    resize();
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.uniform1f(uTime, engine.time);
    gl.uniform2f(uPointer, engine.pointer.x, 1 - engine.pointer.y);
    gl.uniform1f(uScroll, engine.scroll);
    gl.uniform4fv(uShocks, engine.shockUniforms());
    gl.uniform1f(uWormsign, engine.wormsign ? Math.max(engine.wormsignProgress, 0.001) : 0);
    gl.uniform1f(uFlash, engine.flash);
    gl.uniform1f(uWind, engine.pointer.x - 0.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const destroy = () => {
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (vao) gl.deleteVertexArray(vao);
  };

  resize();
  engine.setShader(true, "webgl2");
  return { resize, draw, destroy, backend: "webgl2" };
}

export function createCanvas2DRenderer(canvas: HTMLCanvasElement): DesertRenderer {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const draw = () => {
    resize();
    const w = canvas.width;
    const h = canvas.height;
    const night = engine.scroll;
    const horizon = h * (0.46 - engine.scroll * 0.06);

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, night > 0.5 ? "#070605" : "#2a160c");
    sky.addColorStop(1, night > 0.5 ? "#3a2214" : "#d98a36");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);

    const sunGlow = ctx.createRadialGradient(w * 0.72, horizon - h * 0.12, h * 0.01, w * 0.72, horizon - h * 0.12, h * 0.16);
    sunGlow.addColorStop(0, night > 0.5 ? "rgba(255, 243, 214, 0.7)" : "#fff3d6");
    sunGlow.addColorStop(0.22, night > 0.5 ? "rgba(229, 154, 69, 0.45)" : "rgba(229, 154, 69, 0.7)");
    sunGlow.addColorStop(1, "rgba(229, 154, 69, 0)");
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(w * 0.72, horizon - h * 0.12, h * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = night > 0.5 ? "#e8c48a" : "#fff3d6";
    ctx.beginPath();
    ctx.arc(w * 0.72, horizon - h * 0.12, h * 0.028, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = night > 0.5 ? "#d9a15a" : "#f6e2b8";
    ctx.beginPath();
    ctx.arc(w * 0.80, horizon - h * 0.08, h * 0.018, 0, Math.PI * 2);
    ctx.fill();

    const sand = ctx.createLinearGradient(0, horizon, 0, h);
    sand.addColorStop(0, night > 0.5 ? "#5a3418" : "#d98a36");
    sand.addColorStop(1, "#120f0c");
    ctx.fillStyle = sand;
    ctx.fillRect(0, horizon, w, h - horizon);

    ctx.strokeStyle = "rgba(232, 213, 183, 0.18)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      const yBase = horizon + ((h - horizon) * (i + 1)) / 8;
      for (let x = 0; x <= w; x += 8) {
        const y =
          yBase +
          Math.sin(x * 0.008 + engine.time * 0.4 + i) * (10 + i * 3) +
          Math.sin(x * 0.02 + i) * 4;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (const s of engine.shocks) {
      const age = engine.time - s.start;
      if (age < 0 || age > 2.55) continue;
      const radius = age * Math.max(w, h) * 0.58;
      const fade = 1 - age / 2.55;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(232, 190, 120, ${0.85 * fade})`;
      ctx.lineWidth = 6 * fade + 1;
      ctx.arc(s.x * w, s.y * h, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.4 * fade})`;
      ctx.lineWidth = 2;
      ctx.arc(s.x * w, s.y * h, radius * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (engine.wormsign) {
      const x = (-0.08 + engine.wormsignProgress * 1.16) * w;
      ctx.fillStyle = "rgba(42, 24, 12, 0.55)";
      ctx.beginPath();
      ctx.ellipse(x, horizon + 10, w * 0.09, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(217, 138, 54, 0.38)";
      ctx.beginPath();
      ctx.ellipse(x, horizon - 28, w * 0.07, 54, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  engine.setShader(true, "canvas2d");
  return { resize, draw, destroy: () => undefined, backend: "canvas2d" };
}

export function createDesertRenderer(canvas: HTMLCanvasElement): DesertRenderer {
  try {
    return createWebGLRenderer(canvas);
  } catch (error) {
    console.warn("WebGL2 desert fallback", error);
    return createCanvas2DRenderer(canvas);
  }
}
