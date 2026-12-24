import * as THREE from "three";
import type { AtmosphereUniforms } from "./core/atmosphere";
import type { ViewUniforms } from "./core/types";

/* Spice: glittering motes that drift around the camera and catch the low sun. (Sand grains live in core/sandPool.) */

const SPICE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uPxScale;
uniform vec3 uDrift;
uniform float uSpiceBoost;
varying float vAlpha;
varying vec3 vWorld;
void main() {
  vec3 box = vec3(220.0, 70.0, 220.0);
  vec3 p = (aSeed.xyz - 0.5) * box;
  p += uDrift * uTime * (0.5 + aSeed.w);
  p.y += sin(uTime * 0.35 + aSeed.w * 6.28) * 2.5;
  vec3 rel = p - cameraPosition;
  rel = mod(rel + box * 0.5, box) - box * 0.5;
  rel.y = rel.y * 0.55 - 4.0;
  vec3 world = cameraPosition + rel;
  vWorld = world;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float depth = max(-mv.z, 0.1);
  float tw = 0.5 + 0.5 * sin(uTime * (1.5 + aSeed.w * 3.5) + aSeed.x * 40.0);
  tw = pow(tw, 3.0);
  float size = (0.1 + 0.16 * aSeed.y);
  gl_PointSize = clamp(size * uPxScale / depth, 1.2, 6.0) * (0.6 + 0.8 * tw);
  float near = smoothstep(3.0, 9.0, depth);
  float far = 1.0 - smoothstep(70.0, 110.0, depth);
  float show = step(aSeed.z, 0.55 + 0.45 * uSpiceBoost);
  vAlpha = near * far * (0.25 + 0.75 * tw) * show * (1.0 + 1.6 * uSpiceBoost);
  gl_Position = projectionMatrix * mv;
}
`;

const SPICE_FRAG = /* glsl */ `
uniform vec3 uSpice;
varying float vAlpha;
varying vec3 vWorld;
uniform vec3 uSunDir;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  float a = smoothstep(0.5, 0.0, r);
  a = a * a * vAlpha;
  if (a < 0.004) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  vec3 col = uSpice * (0.7 + 2.2 * fwd);
  gl_FragColor = vec4(col * a, a);
}
`;

export class Spice {
  readonly points: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;

  constructor(atmosphere: AtmosphereUniforms, view: ViewUniforms, count: number) {
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    this.uniforms = {
      uTime: atmosphere.uTime,
      uSunDir: atmosphere.uSunDir,
      uSpiceBoost: atmosphere.uSpiceBoost,
      uPxScale: view.uPxScale,
      uDrift: { value: new THREE.Vector3(2.4, 0.2, 0.9) },
      uSpice: { value: new THREE.Color("#ff7a1a").multiplyScalar(1.6) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SPICE_VERT,
      fragmentShader: SPICE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
