import * as THREE from "three";
import { DUNE_GLSL, NOISE_GLSL, SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";

/*
 * The storm wall (#10): parallel vertical sheets of billowing dust, one instanced draw. The front sheets are low
 * skirts of dust rolling ahead along the sand; behind them the main wall rises, and the back sheets tower over it.
 * Each sheet's base follows the dunes. Density is domain-warped billow noise (rounded puffs) that churns upward;
 * light comes from the real sun with a one-tap self-shadow, silver edges when the sun is behind the wall, the
 * shared fog, and flashes from lightning inside. Sheets fade out as they pass the camera (the storm pass takes over).
 */

const SEGMENTS = 200;
const MAX_SHEETS = 12;

const VERT = /* glsl */ `
attribute vec4 aSheet; // x: ahead distance of the sheet, y: top altitude above the anchor, z: seed, w: kind (0 skirt, 1 wall, 2 tower)
attribute float aAlpha;
uniform vec3 uOrigin;
uniform vec3 uAhead;
uniform vec3 uAlong;
uniform float uLateral;
uniform float uWidth;
uniform float uCamAhead;
uniform float uCloseFade;
varying vec3 vWorld;
varying vec3 vWall; // along (world units), height above the sand, sheet top above the sand
varying vec4 vSheet;
varying float vAlpha;
varying float vPlane;
varying float vRidge;
${NOISE_GLSL}
${DUNE_GLSL}
void main() {
  float along = uLateral + position.x * uWidth;
  // The front is not a ruler line: it bulges in long lobes.
  float lobes = aSheet.w < 0.5 ? 180.0 : 260.0;
  float ahead = aSheet.x + (fbm2(vec2(along / 900.0 + aSheet.z * 0.37, 1.7)) - 0.5) * lobes;
  vec3 P = uOrigin + uAhead * ahead + uAlong * along;
  float shade = 0.0;
  float g = duneHeight(P.xz, false, shade);
  float topY = uOrigin.y + aSheet.y;
  P.y = position.y < 0.5 ? g - 25.0 : topY;
  vWorld = P;
  vWall = vec3(along, P.y - g, topY - g);
  vSheet = aSheet;
  // Close to the front the storm pass's dust is opaque straight ahead: the deep sheets behind it are not drawn.
  vAlpha = aAlpha * (1.0 - uCloseFade * smoothstep(150.0, 260.0, aSheet.x));
  vPlane = ahead - uCamAhead;
  // The skyline of each sheet rises and falls along the wall (per vertex: it only depends on 'along').
  vRidge = (fbm2(vec2(along / 650.0 + aSheet.z * 3.1, aSheet.z)) - 0.5) * 0.5 + 0.85;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSkyAmb;
uniform vec3 uAhead;
uniform vec3 uAlong;
uniform float uLateral;
uniform float uWidth;
uniform vec3 uDustAlb;
uniform vec3 uDustDark;
uniform float uFogScale;
uniform float uFade;
uniform vec4 uFlash; // xyz world position, w intensity
uniform vec3 uFlashCol;
varying vec3 vWorld;
varying vec3 vWall;
varying vec4 vSheet;
varying float vAlpha;
varying float vPlane;
varying float vRidge;
${NOISE_GLSL}
${SKY_GLSL}

float billow(vec2 p) {
  float s = 0.0;
  float a = 0.55;
  for (int i = 0; i < OCTAVES; i++) {
    s += a * abs(vnoise(p) * 2.0 - 1.0);
    p = p * 2.13 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return s;
}

// The coarsest octave only: enough for the self-shadow tap.
float billow1(vec2 p) {
  return abs(vnoise(p) * 2.0 - 1.0);
}

void main() {
  // Cheap terms first: sheets faded out (ends, the camera crossing, hidden in the dust) cost no noise.
  float ends = 1.0 - smoothstep(0.36, 0.5, abs(vWall.x - uLateral) / uWidth);
  float near = smoothstep(14.0, 160.0, abs(vPlane));
  float pre = vAlpha * uFade * ends * near;
  if (pre < 0.003) discard;
  float kind = vSheet.w;
  float seed = vSheet.z;
  float along = vWall.x;
  float h = vWall.y;
  float top = max(vWall.z, 1.0);
  float t = uTime;
  bool skirt = kind < 0.5;
  // Big structure: the top line rises and falls along the wall, and the face churns upward.
  float scale = skirt ? 70.0 : 210.0;
  vec2 q = vec2(along, h) / scale;
  vec2 drift = vec2(t * 0.02, -t * (skirt ? 0.11 : 0.035));
  vec2 warp = vec2(vnoise(q * 0.6 + seed + drift * 0.6), vnoise(q * 0.6 + seed + 5.2 - drift * 0.4)) - 0.5;
  vec2 bq = q + warp * 1.5 + drift;
  float b = billow(bq);
  float edge = top * vRidge + (b - 0.42) * scale * 1.1;
  float d = edge - h;
  if (d < -scale * 0.7) discard;
  float dens = smoothstep(0.0, scale * (skirt ? 0.9 : 0.5), d);
  // The skirt is torn and thins toward its top.
  if (skirt) dens *= smoothstep(0.12, 0.55, b) * (1.0 - 0.55 * smoothstep(0.4, 1.0, h / top));
  float alpha = dens * pre;
  if (alpha < 0.003) discard;

  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 S = uSunDir;
  // One tap toward the sun (in the sheet's plane) darkens the far side of each puff.
  vec2 L2 = normalize(vec2(dot(S, uAlong), S.y) + vec2(0.0, 0.0001));
  float self = clamp(0.6 + (billow1(bq) - billow1(bq + L2 * 0.2)) * 1.6, 0.0, 1.0);
  float facing = dot(S, -uAhead); // > 0: the sun lights the face we see
  float lit = mix(0.22, 1.0, smoothstep(-0.35, 0.6, facing)) * self;
  float height = smoothstep(-0.1, 1.0, h / top);
  // The base of the wall is choked and dark; the billowing tops catch the sun.
  lit *= mix(0.18, 1.0, height * height);
  // Deep inside the wall the light dies.
  lit *= mix(1.0, 0.35, smoothstep(scale * 0.4, scale * 2.2, d));
  vec3 amb = uSkyAmb * (0.45 + 0.6 * height);
  vec3 col = uDustAlb * (uSunCol * 0.1 * lit + amb);
  col = mix(uDustDark * (amb * 1.2 + uSunCol * 0.01), col, smoothstep(0.0, 0.6, lit + 0.05));
  // Silver lining: thin dust at the edges glows when the sun is behind the wall.
  float back = pow(max(dot(-V, S), 0.0), 5.0);
  col += uSunCol * 0.25 * back * (1.0 - dens) * smoothstep(0.0, 0.3, dens);
  // Lightning inside lights the dust around it.
  if (uFlash.w > 0.0) {
    float fd = length(vWorld - uFlash.xyz);
    col += uFlashCol * uFlash.w * (exp(-fd / 150.0) * 1.8 + exp(-fd / 520.0) * 0.4);
  }
  col = mix(col, skyFog(-V), fogFactor(dist * uFogScale));
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/** One sheet of the wall: offset behind the front, top altitude, seed, kind (0 skirt, 1 wall, 2 tower), opacity. */
export type SheetSpec = { offset: number; height: number; seed: number; kind: 0 | 1 | 2; alpha: number };

export class StormWall {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo: THREE.InstancedBufferGeometry;
  private sheetAttr: THREE.InstancedBufferAttribute;
  private alphaAttr: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private order: number[] = [];
  private dist: number[] = [];

  constructor(atmosphere: AtmosphereUniforms, octaves: number) {
    const base = new THREE.PlaneGeometry(1, 1, SEGMENTS, 1);
    // Plane x runs -0.5..0.5 along the wall; y is 0 at the base and 1 at the top.
    const pos = base.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + 0.5);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setIndex(base.getIndex());
    this.geo.setAttribute("position", pos);
    this.sheetAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHEETS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHEETS), 1).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("aSheet", this.sheetAttr);
    this.geo.setAttribute("aAlpha", this.alphaAttr);
    this.geo.instanceCount = 0;
    this.uniforms = {
      ...atmosphere,
      uOrigin: { value: new THREE.Vector3() },
      uAhead: { value: new THREE.Vector3(0, 0, -1) },
      uAlong: { value: new THREE.Vector3(1, 0, 0) },
      uLateral: { value: 0 },
      uWidth: { value: 10000 },
      uCamAhead: { value: 0 },
      uDustAlb: { value: new THREE.Color("#c48a55") },
      uDustDark: { value: new THREE.Color("#3d2416") },
      uFogScale: { value: 0.16 },
      uFade: { value: 0 },
      uCloseFade: { value: 0 },
      uFlash: { value: new THREE.Vector4() },
      uFlashCol: { value: new THREE.Color(0.62, 0.74, 1.0) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { OCTAVES: octaves },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = "storm-wall";
    base.dispose();
  }

  setOctaves(n: number) {
    if (this.mat.defines.OCTAVES === n) return;
    this.mat.defines.OCTAVES = n;
    this.mat.needsUpdate = true;
  }

  /**
   * Place the sheets: `front` is the front's distance ahead of the anchor along `ahead`, `camAhead` the camera's.
   * Sheets are drawn far to near by distance from the camera's plane, so the blend is right on both sides.
   */
  layout(sheets: readonly SheetSpec[], front: number, camAhead: number) {
    const n = Math.min(sheets.length, MAX_SHEETS);
    const order = this.order;
    const dist = this.dist;
    order.length = n;
    dist.length = n;
    for (let i = 0; i < n; i++) {
      order[i] = i;
      dist[i] = Math.abs(front + sheets[i].offset - camAhead);
    }
    // Far to near (insertion sort: a dozen sheets, no allocation).
    for (let i = 1; i < n; i++) {
      const o = order[i];
      let j = i - 1;
      while (j >= 0 && dist[order[j]] < dist[o]) {
        order[j + 1] = order[j];
        j--;
      }
      order[j + 1] = o;
    }
    const sa = this.sheetAttr.array as Float32Array;
    const aa = this.alphaAttr.array as Float32Array;
    for (let k = 0; k < n; k++) {
      const s = sheets[order[k]];
      sa[k * 4] = front + s.offset;
      sa[k * 4 + 1] = s.height;
      sa[k * 4 + 2] = s.seed;
      sa[k * 4 + 3] = s.kind;
      aa[k] = s.alpha;
    }
    this.sheetAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.geo.instanceCount = n;
    this.uniforms.uCamAhead.value = camAhead;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
