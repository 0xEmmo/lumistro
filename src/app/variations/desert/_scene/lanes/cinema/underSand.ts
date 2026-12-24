import * as THREE from "three";
import { NOISE_GLSL } from "../../common";
import type { PostChain, ShaderPass } from "../../core/post";

/*
 * The worm's point of view under the sand (#14, shot 3): a full-screen HDR pass that replaces the frame while the
 * shot runs. Dark amber all round, the lit underside of the surface shimmering above, sand streaming past out of the
 * vanishing point, and ahead the thumper: a glow that swells as the worm closes in and flares on every beat, each
 * beat sending a pressure ring rushing past.
 */

const FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uRes;
uniform float uTime;
uniform float uMix;
uniform float uBeat;
uniform float uPeriod;
uniform float uNear;
uniform float uSpeed;
uniform vec2 uTarget;
varying vec2 vUv;
${NOISE_GLSL}

float ridged(vec2 q) {
  float a = vnoise(q);
  float b = vnoise(q * 1.93 + 7.1);
  return pow(1.0 - abs(a - b), 7.0);
}

void main() {
  vec3 scene = texture2D(tInput, vUv).rgb;
  if (uMix < 0.001) {
    gl_FragColor = vec4(scene, 1.0);
    return;
  }
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 p = (vUv - uTarget) * asp;
  float r = max(length(p), 1e-3);
  float ang = atan(p.y, p.x);
  float t = uTime;
  float travel = t * uSpeed;

  // Dark amber: a little light filters down from the surface above, the depths below are nearly black.
  vec3 deep = vec3(0.016, 0.006, 0.002);
  vec3 lit = vec3(0.42, 0.17, 0.045);
  float up = smoothstep(-0.55, 0.7, p.y);
  vec3 col = mix(deep, lit * 0.32, up * up);

  // The surface above, seen from beneath: a ceiling plane with light shimmering through it, rushing overhead.
  float y = p.y + 0.03;
  if (y > 0.0) {
    float z = 0.16 / y;
    vec2 q = vec2(p.x * z * 2.2, z * 2.0 + travel * 0.9);
    float c = ridged(q + vec2(0.0, t * 0.35)) * 0.7 + ridged(q * 2.3 - vec2(t * 0.2, 0.0)) * 0.45;
    float fade = exp(-z * 0.22) * smoothstep(0.0, 0.12, y);
    col += vec3(0.95, 0.52, 0.17) * c * fade * 0.55;
    col += lit * 0.25 * fade;
  }

  // Sand streaming past: streaks pulled out of the vanishing point, faster toward the edges.
  float tun = 0.22 / r;
  float s1 = vnoise(vec2(ang * 34.0, tun * 2.5 - travel * 1.6));
  float s2 = vnoise(vec2(ang * 90.0 + 3.0, tun * 5.0 - travel * 2.4));
  float streak = smoothstep(0.62, 1.0, s1) * 0.7 + smoothstep(0.72, 1.0, s2) * 0.5;
  streak *= smoothstep(0.04, 0.35, r);
  col += vec3(0.55, 0.3, 0.12) * streak * (0.18 + 0.4 * up);
  // Grains flicking by close to the lens.
  float g = hash12(floor(vec2(ang * 60.0, tun * 9.0 - travel * 3.0)));
  col += vec3(1.0, 0.6, 0.28) * step(0.985, g) * smoothstep(0.25, 0.8, r) * 0.6;

  // The thumper ahead: a glow that swells as we close in and flares on each beat.
  float flash = exp(-uBeat * 5.5);
  float size = mix(0.012, 0.075, uNear * uNear);
  float core = exp(-r * r / (size * size));
  float halo = exp(-r / (size * 3.5));
  col += vec3(1.0, 0.6, 0.26) * (core * (0.8 + 3.0 * flash) + halo * (0.12 + 0.6 * flash)) * (0.5 + 0.8 * uNear);

  // Each beat sends a pressure ring out of the glow and past the lens.
  for (int k = 0; k < 3; k++) {
    float bt = uBeat + float(k) * uPeriod;
    float rr = bt * (0.4 + 1.1 * bt);
    float w = 0.01 + 0.05 * rr;
    float ring = exp(-pow((r - rr) / w, 2.0)) * exp(-bt * 1.5);
    col += vec3(0.9, 0.5, 0.2) * ring * 0.5;
  }

  // Lens: heavy vignette and a breath of grit.
  float v = length((vUv - 0.5) * asp);
  col *= 1.0 - 0.7 * smoothstep(0.35, 1.05, v);
  col *= 0.9 + 0.2 * hash12(vUv * uRes + fract(t) * 91.0);
  gl_FragColor = vec4(mix(scene, col, uMix), 1.0);
}
`;

export class UnderSandPass {
  readonly pass: ShaderPass;
  private remove: () => void;

  constructor(post: PostChain) {
    this.pass = post.shaderPass({
      id: "cinematics:pov",
      slot: "haze",
      order: -100,
      enabled: false,
      fragmentShader: FRAG,
      uniforms: {
        uMix: { value: 0 },
        uBeat: { value: 10 },
        uPeriod: { value: 0.7 },
        uNear: { value: 0 },
        uSpeed: { value: 1 },
        uTarget: { value: new THREE.Vector2(0.5, 0.5) },
      },
    });
    this.remove = post.add(this.pass);
  }

  /** Show the shot (mix 0 hides it and skips the pass). */
  set(mix: number, beat: number, period: number, near: number, speed: number, tx: number, ty: number) {
    const u = this.pass.uniforms;
    u.uMix.value = mix;
    u.uBeat.value = beat;
    u.uPeriod.value = period;
    u.uNear.value = near;
    u.uSpeed.value = speed;
    (u.uTarget.value as THREE.Vector2).set(tx, ty);
    this.pass.enabled = mix > 0.001;
  }

  dispose() {
    this.remove();
  }
}
