import * as THREE from "three";
import { NOISE_GLSL } from "../../common";
import { FullScreen, FULLSCREEN_VERT } from "../../core/fullscreen";
import type { PostPass } from "../../core/post";
import type { Frame } from "../../core/types";

/*
 * The 'storm' post pass (#10). The storm is a slab of dust moving along `ahead` (dense front half, thinning toward
 * the back). For every pixel the pass measures how far its view ray travels through the slab before it hits the
 * scene (scene depth) or the reach limit, and mixes in the dust by that optical depth: so the right side of the
 * frame is swallowed first as the front sweeps in, near sand still shows through thin dust, and the far view goes.
 * The dust is lit from above and darkens at the core; lightning lights it from within; grit streaks race with the
 * wind. Then the near dust (puffs, grit) and the bolts are drawn over the haze, depth-faded against the scene.
 */

const FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tDepth;
uniform float uHasDepth;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uNearFar;
uniform vec2 uTanFov;
uniform mat3 uCamRot;
uniform vec3 uAhead;
uniform float uCamAhead;
uniform float uFront;
uniform float uThick;
uniform float uReach;
uniform float uSigma;
uniform vec3 uDustLit;
uniform vec3 uDustDark;
uniform float uDark;
uniform float uHaze;
uniform vec4 uFlash;
uniform vec3 uFlashCol;
uniform vec2 uWind;
uniform float uStreaks;
varying vec2 vUv;
${NOISE_GLSL}

// Length of the ray [0, len] inside the slab [a, b] (in the 'ahead' coordinate).
float slab(float w0, float k, float a, float b, float len) {
  if (abs(k) < 1e-4) return (w0 >= a && w0 <= b) ? len : 0.0;
  float t1 = (a - w0) / k;
  float t2 = (b - w0) / k;
  return max(min(max(t1, t2), len) - max(min(t1, t2), 0.0), 0.0);
}

void main() {
  vec2 uv = vUv;
  vec3 col = texture2D(tInput, uv).rgb;
  vec3 dirV = normalize(vec3((uv * 2.0 - 1.0) * uTanFov, -1.0));
  vec3 dirW = uCamRot * dirV;
  float z = uHasDepth > 0.5 ? texture2D(tDepth, uv).r : 1.0;
  float n = uNearFar.x;
  float f = uNearFar.y;
  float L = z >= 0.99999 ? 1e6 : ((n * f) / (f - z * (f - n))) / max(-dirV.z, 1e-3);
  float len = min(L, uReach);
  float k = dot(dirW, uAhead);
  float mid = uFront + uThick * 0.55;
  float inside = slab(uCamAhead, k, uFront, mid, len) + 0.45 * slab(uCamAhead, k, mid, uFront + uThick, len);

  float aspect = uRes.x / uRes.y;
  vec2 sp = vec2(uv.x * aspect, uv.y);
  float n1 = fbm2(sp * 2.3 + uWind * uTime * 0.6);
  float n2 = fbm2(sp * 6.5 + uWind * uTime * 1.6 + n1 * 2.0);
  float tau = uSigma * inside * (0.55 + 0.9 * n1 + 0.35 * (n2 - 0.5));
  float T = exp(-tau) * (1.0 - clamp(uHaze * (0.8 + 0.4 * n1), 0.0, 1.0));

  if (T < 0.997) {
    float o = 1.0 - T;
#if STORM_BLUR
    // Scattering softens what is left of the scene.
    vec2 px = (1.0 + 4.0 * o) / uRes;
    vec3 soft = texture2D(tInput, uv + vec2(px.x, px.y)).rgb + texture2D(tInput, uv + vec2(-px.x, px.y)).rgb
              + texture2D(tInput, uv + vec2(px.x, -px.y)).rgb + texture2D(tInput, uv - px).rgb;
    col = mix(col, soft * 0.25, o * 0.85);
#endif
    float up = smoothstep(-0.55, 0.75, dirW.y);
    float shade = clamp(up * 0.6 + (n1 - 0.5) * 1.5 + (n2 - 0.5) * 0.6 + 0.2, 0.0, 1.0);
    vec3 dust = mix(uDustDark, uDustLit, shade);
    dust *= 1.0 - uDark * (0.9 - 0.25 * up);
    if (uFlash.z > 0.0) {
      float fd = length((uv - uFlash.xy) * vec2(aspect, 1.0));
      dust += uFlashCol * uFlash.z * (exp(-fd / uFlash.w) * 1.4 + 0.3) * (0.55 + 0.7 * n1);
    }
    col = mix(dust, col, T);
  }

  if (uStreaks > 0.001) {
    vec2 wd = normalize(uWind + vec2(1e-4, 0.0));
    vec2 q = vec2(dot(sp, vec2(-wd.y, wd.x)), dot(sp, wd));
    float s = vnoise(vec2(q.x * 230.0, q.y * 4.0 - uTime * 16.0));
    s = smoothstep(0.8, 0.98, s) * (0.4 + 0.6 * vnoise(vec2(q.x * 26.0, q.y * 1.2 - uTime * 5.0)));
    col += uDustLit * s * uStreaks * 1.1;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export class StormPass implements PostPass {
  readonly id = "storm";
  readonly slot = "storm" as const;
  order = 0;
  enabled = false;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** Drawn over the haze each frame: near dust and the bolts' overlay. */
  readonly overlay = new THREE.Scene();
  camera: THREE.Camera | null = null;
  private mat: THREE.ShaderMaterial;
  private fs: FullScreen;
  private warmCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(blur: boolean) {
    this.uniforms = {
      tInput: { value: null },
      tDepth: { value: null },
      uHasDepth: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uNearFar: { value: new THREE.Vector2(0.5, 6000) },
      uTanFov: { value: new THREE.Vector2(1, 1) },
      uCamRot: { value: new THREE.Matrix3() },
      uAhead: { value: new THREE.Vector3(0, 0, -1) },
      uCamAhead: { value: 0 },
      uFront: { value: 1e5 },
      uThick: { value: 600 },
      uReach: { value: 260 },
      uSigma: { value: 0.024 },
      uDustLit: { value: new THREE.Color(0.8, 0.55, 0.3) },
      uDustDark: { value: new THREE.Color(0.15, 0.08, 0.04) },
      uDark: { value: 0 },
      uHaze: { value: 0 },
      uFlash: { value: new THREE.Vector4(0.5, 0.5, 0, 0.3) },
      uFlashCol: { value: new THREE.Color(0.62, 0.74, 1.0) },
      uWind: { value: new THREE.Vector2(-1, 0.1) },
      uStreaks: { value: 0 },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FRAG,
      defines: { STORM_BLUR: blur ? 1 : 0 },
      depthTest: false,
      depthWrite: false,
    });
    this.fs = new FullScreen(this.mat);
  }

  setBlur(on: boolean) {
    const v = on ? 1 : 0;
    if (this.mat.defines.STORM_BLUR === v) return;
    this.mat.defines.STORM_BLUR = v;
    this.mat.needsUpdate = true;
  }

  render(renderer: THREE.WebGLRenderer, input: THREE.Texture | null, output: THREE.WebGLRenderTarget | null, f: Frame) {
    const u = this.uniforms;
    u.tInput.value = input;
    u.uTime.value = f.time;
    const prev = renderer.getRenderTarget();
    this.fs.render(renderer, output);
    if (this.camera && this.overlay.children.length) {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(this.overlay, this.camera);
      renderer.autoClear = auto;
    }
    renderer.setRenderTarget(prev);
  }

  /**
   * Compile the pass and its overlay now, against an HDR target like the ones it draws into. They live outside
   * ctx.scene, so the orchestrator's warm-up does not reach them; without this the first storm frame would stall.
   */
  warm(renderer: THREE.WebGLRenderer) {
    const prev = renderer.getRenderTarget();
    // A throwaway target (same program variant as any off-screen target), never the post chain's scene target: binding
    // that between the chain's quality change and its resize leaves the MSAA resolve with mismatched attachments.
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    try {
      renderer.setRenderTarget(target);
      renderer.compile(this.fs.mesh, this.warmCam);
      if (this.camera) renderer.compile(this.overlay, this.camera);
    } catch (err) {
      console.warn("[desert] storm pass warm-up failed", err);
    } finally {
      renderer.setRenderTarget(prev);
      target.dispose();
    }
  }

  setSize(w: number, h: number) {
    (this.uniforms.uRes.value as THREE.Vector2).set(w, h);
  }

  dispose() {
    this.fs.dispose();
    this.mat.dispose();
  }
}
