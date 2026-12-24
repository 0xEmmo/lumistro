import * as THREE from "three";
import { NOISE_GLSL } from "../../common";
import type { PostChain, ShaderPass } from "../../core/post";

/*
 * Noon heat (#9): a 'haze' pass. Hot air boils over the sand: the image wobbles in a wide band under the horizon
 * (strongest at the horizon, where the light crosses the most hot air), and pools of mirage just below the
 * horizon reflect the pale sky like water. Runs only while the noon preset has weight.
 */

const FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uRes;
uniform float uTime;
uniform float uHeat;
uniform float uHorizonY;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  float below = uHorizonY - uv.y;
  // Shimmer: zero above the horizon, strongest just under it, fading toward the foreground.
  float band = smoothstep(-0.012, 0.01, below) * exp(-max(below, 0.0) * 5.5);
  vec2 q = vec2(uv.x * aspect, uv.y);
  vec2 w = vec2(
    vnoise(q * vec2(34.0, 120.0) + vec2(0.0, -uTime * 3.1)) - 0.5,
    vnoise(q * vec2(40.0, 90.0) + vec2(uTime * 1.3, -uTime * 2.4)) - 0.5
  );
  vec2 suv = uv + w * band * uHeat * vec2(0.0022, 0.0045);
  vec3 col = texture2D(tInput, suv).rgb;

  // Mirage: pools just under the horizon that mirror the sky above it.
  float pool = smoothstep(0.0, 0.004, below) * (1.0 - smoothstep(0.006, 0.026, below));
  float patches = smoothstep(0.42, 0.72, vnoise(vec2(uv.x * aspect * 5.0 + uTime * 0.05, 3.7)));
  float m = pool * patches * uHeat;
  if (m > 0.002) {
    vec2 ruv = vec2(suv.x + w.x * 0.004, uHorizonY + below * 1.6 + 0.004);
    vec3 sky = texture2D(tInput, clamp(ruv, 0.0, 1.0)).rgb;
    col = mix(col, sky * 0.96, m * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export class HeatPass {
  readonly pass: ShaderPass;
  private remove: () => void;

  constructor(post: PostChain) {
    this.pass = post.shaderPass({
      id: "sky-heat",
      slot: "haze",
      fragmentShader: FRAG,
      // The horizon line is the grade's own uniform, shared by reference, so it is always this frame's.
      uniforms: { uHeat: { value: 0 }, uHorizonY: post.uniforms.uHorizonY as THREE.IUniform<number> },
      minLevel: 1,
      enabled: false,
    });
    this.remove = post.add(this.pass);
  }

  /** Compile the pass now (post passes are outside the orchestrator's warm-up), so noon does not stall a frame. */
  warm(renderer: THREE.WebGLRenderer) {
    const prev = renderer.getRenderTarget();
    // Compile against a throwaway target, never the post chain's own: binding the scene target while the chain is
    // mid-rebuild (a tier change) sets it up at a stale size and leaves its depth attachment mismatched.
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mesh = new THREE.Mesh(geo, this.pass.material);
    try {
      renderer.setRenderTarget(target);
      renderer.compile(mesh, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    } catch (err) {
      console.warn("[desert] heat pass warm-up failed", err);
    } finally {
      renderer.setRenderTarget(prev);
      geo.dispose();
      target.dispose();
    }
  }

  /** Heat amount 0..1 (0 disables the pass). */
  set(heat: number) {
    const on = heat > 0.004;
    this.pass.enabled = on;
    if (on) this.pass.uniforms.uHeat.value = heat;
  }

  dispose() {
    this.remove();
  }
}
