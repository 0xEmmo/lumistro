import * as THREE from "three";
import { FullScreen, FULLSCREEN_VERT } from "../../core/fullscreen";

/*
 * A tiny GPGPU helper: particle state lives in floating-point textures, updated by a full-screen pass that reads the
 * previous state and writes the next (ping-pong). Several state textures are written at once through WebGL2 multiple
 * render targets. No workers, no WebAssembly.
 */

/** The best float render-target type this GPU can draw into, or null. */
export function floatTargetType(renderer: THREE.WebGLRenderer, needFull = false): THREE.TextureDataType | null {
  if (renderer.extensions.has("EXT_color_buffer_float")) return THREE.FloatType;
  if (!needFull && renderer.extensions.has("EXT_color_buffer_half_float")) return THREE.HalfFloatType;
  return null;
}

/** Smallest square texture side that holds `count` texels. */
export const sideFor = (count: number) => Math.max(1, Math.ceil(Math.sqrt(Math.max(1, count))));

const SEED_FRAG = (n: number) => /* glsl */ `
precision highp float;
${Array.from({ length: n }, (_, i) => `uniform sampler2D tSeed${i};\nlayout(location = ${i}) out vec4 o${i};`).join("\n")}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
${Array.from({ length: n }, (_, i) => `  o${i} = texelFetch(tSeed${i}, c, 0);`).join("\n")}
}
`;

type Renderer = THREE.WebGLRenderer;

/**
 * State textures `names[i]` (RGBA) of side `size`. The simulation material must use glslVersion GLSL3, declare a
 * `uniform sampler2D <name>` per state texture and `layout(location = i) out vec4 ...` per output, in the same order.
 */
export class PingPong {
  readonly size: number;
  readonly names: readonly string[];
  readonly material: THREE.ShaderMaterial;
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private cur: 0 | 1 = 0;
  private fs: FullScreen;
  private clear = new THREE.Color();

  constructor(size: number, names: readonly string[], type: THREE.TextureDataType, material: THREE.ShaderMaterial) {
    this.size = size;
    this.names = names;
    this.material = material;
    const opts = {
      count: names.length,
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    this.targets = [new THREE.WebGLRenderTarget(size, size, opts), new THREE.WebGLRenderTarget(size, size, opts)];
    for (const rt of this.targets) {
      for (const t of rt.textures) {
        t.generateMipmaps = false;
        t.minFilter = THREE.NearestFilter;
        t.magFilter = THREE.NearestFilter;
      }
    }
    this.fs = new FullScreen(material);
  }

  /** Current state texture `i` (what renderers should read this frame). */
  texture(i: number): THREE.Texture {
    return this.targets[this.cur].textures[i];
  }

  /** Overwrite the current state from RGBA float arrays (size × size × 4 each). */
  seed(renderer: Renderer, data: readonly Float32Array[]) {
    const n = this.names.length;
    const uniforms: Record<string, THREE.IUniform> = {};
    const textures: THREE.DataTexture[] = [];
    for (let i = 0; i < n; i++) {
      const tex = new THREE.DataTexture(data[i], this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
      tex.needsUpdate = true;
      textures.push(tex);
      uniforms[`tSeed${i}`] = { value: tex };
    }
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SEED_FRAG(n),
      depthTest: false,
      depthWrite: false,
    });
    const fs = new FullScreen(mat);
    this.withState(renderer, () => fs.render(renderer, this.targets[this.cur]));
    fs.dispose();
    mat.dispose();
    for (const t of textures) t.dispose();
  }

  /** One step: bind the current state to the material, draw into the other target, swap. */
  step(renderer: Renderer) {
    const src = this.targets[this.cur];
    const u = this.material.uniforms;
    for (let i = 0; i < this.names.length; i++) u[this.names[i]].value = src.textures[i];
    const next: 0 | 1 = this.cur === 0 ? 1 : 0;
    this.withState(renderer, () => this.fs.render(renderer, this.targets[next]));
    this.cur = next;
  }

  /** Run `fn` with clean renderer state and restore the caller's target, clear colour and autoClear after. */
  withState(renderer: Renderer, fn: () => void) {
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    renderer.getClearColor(this.clear);
    const prevAlpha = renderer.getClearAlpha();
    renderer.autoClear = false;
    try {
      fn();
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(this.clear, prevAlpha);
      renderer.autoClear = prevAuto;
    }
  }

  dispose() {
    this.fs.dispose();
    this.targets[0].dispose();
    this.targets[1].dispose();
  }
}
