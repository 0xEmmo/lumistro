import * as THREE from "three";
import { NOISE_GLSL } from "../../common";

/*
 * Inside the storm (#10): grit streaks whipping past the lens and slow soft puffs of dust that give the haze depth.
 * Both live in boxes that wrap around the camera and ride the storm wind. The storm pass draws them over its haze
 * (they are the nearest dust), faded against the scene depth so a dune in front still hides them.
 */

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform vec2 uNearFar;
float sceneDepth() {
  float z = texture2D(tDepth, gl_FragCoord.xy / uRes).r;
  return (uNearFar.x * uNearFar.y) / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
}
`;

const GRIT_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uBox;
uniform float uBlur;
uniform vec2 uRes;
uniform float uPxScale;
uniform float uAmount;
varying float vAlpha;
varying float vAcross;
varying float vAlong;
varying float vDepth;
void main() {
  float sp = 0.6 + 0.8 * aSeed.w;
  vec3 wob = vec3(sin(uTime * (1.3 + aSeed.w * 2.0) + aSeed.x * 30.0), 0.5 * sin(uTime * 2.3 + aSeed.y * 40.0), cos(uTime * (1.1 + aSeed.w) + aSeed.z * 25.0));
  float wl = length(uWind);
  vec3 vel = uWind * sp + wob * wl * 0.14;
  vec3 p = (aSeed.xyz - 0.5) * uBox + uWind * sp * uTime + wob * wl * 0.02;
  vec3 rel = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 world = cameraPosition + rel;
  vec3 prev = world - vel * uBlur;
  vec4 c0 = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(prev, 1.0);
  vAlpha = 0.0;
  if (uAmount < 0.002 || c0.w < 0.8 || c1.w < 0.8) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 d = (c0.xy / c0.w - c1.xy / c1.w) * uRes * 0.5;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float size = 0.05 + 0.07 * fract(aSeed.w * 7.3);
  float wpx = size * uPxScale / c0.w;
  float wq = max(wpx, 0.7);
  vec4 c = mix(c1, c0, position.x);
  vec2 off = nrm * position.y * wq + dir * (position.x * 2.0 - 1.0) * wq;
  c.xy += off / uRes * 2.0 * c.w;
  gl_Position = c;
  vec3 e = abs(rel) / uBox * 2.0;
  float edge = max(max(e.x, e.y), e.z);
  // Thin grains far away fade by coverage, so they shimmer less.
  vAlpha = uAmount * (1.0 - smoothstep(0.65, 1.0, edge)) * smoothstep(0.8, 2.5, c0.w) * min(wpx / 0.7, 1.0) * (0.35 + 0.65 * fract(aSeed.z * 13.1));
  vAcross = position.y;
  vAlong = position.x;
  vDepth = c0.w;
}
`;

const GRIT_FRAG = /* glsl */ `
uniform vec3 uLit;
${DEPTH_GLSL}
varying float vAlpha;
varying float vAcross;
varying float vAlong;
varying float vDepth;
void main() {
  if (vAlpha < 0.002) discard;
  float a = exp(-vAcross * vAcross * 3.0) * smoothstep(0.0, 0.35, vAlong) * (0.4 + 0.6 * vAlong);
  a *= vAlpha * smoothstep(-2.0, 2.0, sceneDepth() - vDepth);
  if (a < 0.002) discard;
  gl_FragColor = vec4(uLit * a, a * 0.85);
}
`;

const PUFF_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uBox;
uniform float uAmount;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vDepth;
varying float vH;
void main() {
  vec3 p = (aSeed.xyz - 0.5) * uBox + uWind * (0.35 + 0.3 * aSeed.w) * uTime;
  vec3 rel = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
  rel.y = rel.y * 0.7 - uBox.y * 0.1;
  vec3 world = cameraPosition + rel;
  float size = 8.0 + 26.0 * aSeed.w;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float rot = aSeed.x * 6.283 + uTime * (aSeed.z - 0.5) * 0.4;
  vec2 cs = vec2(cos(rot), sin(rot));
  vec2 q = position.xy;
  mv.xy += vec2(q.x * cs.x - q.y * cs.y, q.x * cs.y + q.y * cs.x) * size;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy;
  vec3 e = abs(rel) / uBox * 2.0;
  float edge = max(max(e.x, e.z), e.y * 0.8);
  vAlpha = uAmount * (1.0 - smoothstep(0.6, 1.0, edge)) * smoothstep(size * 0.8, size * 1.8, -mv.z);
  if (vAlpha < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vSeed = aSeed.w * 37.0 + aSeed.x * 11.0;
  vDepth = -mv.z;
  vH = clamp(rel.y / uBox.y + 0.5, 0.0, 1.0);
}
`;

const PUFF_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uLit;
uniform vec3 uDark;
uniform vec3 uFlash;
${NOISE_GLSL}
${DEPTH_GLSL}
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vDepth;
varying float vH;
void main() {
  float r = length(vUv);
  if (r > 1.0 || vAlpha < 0.002) discard;
  float n = 0.65 * vnoise(vUv * 2.2 + vSeed + uTime * 0.07) + 0.35 * vnoise(vUv * 5.1 - vSeed + uTime * 0.11);
  float a = smoothstep(1.0, 0.25, r) * smoothstep(0.25, 0.7, n) * vAlpha;
  a *= smoothstep(0.0, 6.0, sceneDepth() - vDepth);
  if (a < 0.002) discard;
  vec3 col = mix(uDark, uLit, clamp(0.35 + n * 0.5 + vH * 0.3, 0.0, 1.0)) + uFlash * (0.6 + 0.4 * n);
  gl_FragColor = vec4(col * a, a);
}
`;

export class StormParticles {
  readonly grit: THREE.Mesh;
  readonly puffs: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private gritGeo: THREE.InstancedBufferGeometry;
  private puffGeo: THREE.InstancedBufferGeometry;
  private gritMat: THREE.ShaderMaterial;
  private puffMat: THREE.ShaderMaterial;
  private gritMax: number;
  private puffMax: number;

  constructor(view: { uPxScale: { value: number } }, gritCount: number, puffCount: number) {
    this.gritMax = Math.max(1, gritCount);
    this.puffMax = Math.max(1, puffCount);
    this.uniforms = {
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector3(60, -4, 20) },
      uAmount: { value: 0 },
      uLit: { value: new THREE.Color(1, 0.8, 0.6) },
      uDark: { value: new THREE.Color(0.2, 0.12, 0.08) },
      uFlash: { value: new THREE.Color(0, 0, 0) },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNearFar: { value: new THREE.Vector2(0.5, 6000) },
      tDepth: { value: null },
      uPxScale: view.uPxScale,
    };
    const u = this.uniforms;

    const strip = new THREE.BufferGeometry();
    strip.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    strip.setIndex([0, 1, 2, 2, 1, 3]);
    this.gritGeo = this.instanced(strip, this.gritMax);
    this.gritMat = new THREE.ShaderMaterial({
      uniforms: { ...u, uBox: { value: new THREE.Vector3(70, 34, 70) }, uBlur: { value: 1 / 28 } },
      vertexShader: GRIT_VERT,
      fragmentShader: GRIT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.grit = new THREE.Mesh(this.gritGeo, this.gritMat);
    this.grit.frustumCulled = false;
    this.grit.renderOrder = 2;

    const quad = new THREE.BufferGeometry();
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    this.puffGeo = this.instanced(quad, this.puffMax);
    this.puffMat = new THREE.ShaderMaterial({
      uniforms: { ...u, uBox: { value: new THREE.Vector3(170, 46, 170) } },
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.puffs = new THREE.Mesh(this.puffGeo, this.puffMat);
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 1;
    strip.dispose();
    quad.dispose();
  }

  private instanced(src: THREE.BufferGeometry, n: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(src.getIndex());
    g.setAttribute("position", src.getAttribute("position"));
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = n;
    return g;
  }

  /** Visible counts within the allocated maximum (quality). */
  setCounts(grit: number, puffs: number) {
    this.gritGeo.instanceCount = Math.max(0, Math.min(this.gritMax, Math.floor(grit)));
    this.puffGeo.instanceCount = Math.max(0, Math.min(this.puffMax, Math.floor(puffs)));
  }

  dispose() {
    this.gritGeo.dispose();
    this.puffGeo.dispose();
    this.gritMat.dispose();
    this.puffMat.dispose();
  }
}
