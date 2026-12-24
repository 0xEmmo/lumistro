import * as THREE from "three";
import { SKY_GLSL } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";

/*
 * The winged craft (#11): an original ornithopter with a slender segmented fuselage (a bubble-canopied cockpit pod,
 * a heavy wing-root section and a long tapering tail of ringed segments ending in twin fins) and two pairs of long,
 * narrow wings that beat fast and out of phase. Built to read as a crisp silhouette against the sun: a dark body
 * with a sun rim and a canopy glint, wings that glow amber where the sun shines through them, dark wing spars and
 * tip spots that survive at a hundred pixels across.
 *
 * Local frame: +X right, +Y up, -Z forward (the nose). About 29 units long, 32 across the front wings.
 * Motion blur: every wing is drawn as several instances spread across the shutter interval, so a beat smears into
 * a translucent fan, denser at the ends of the stroke where the wing slows.
 */

const BODY_VERT = /* glsl */ `
attribute float aKind;
varying vec3 vN;
varying vec3 vW;
varying float vKind;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vKind = aKind;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const BODY_FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform vec3 uPaint;
uniform float uFogScale;
uniform float uLights;
varying vec3 vN;
varying vec3 vW;
varying float vKind;
${SKY_GLSL}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 S = uSunDir;
  float ndl = max(dot(N, S), 0.0);
  float nv = max(dot(N, V), 0.0);
  float back = pow(max(dot(-V, S), 0.0), 3.0);
  float fres = pow(1.0 - nv, 3.0);
  float glass = step(0.5, vKind) * step(vKind, 1.5);
  float accent = step(1.5, vKind);
  vec3 paint = mix(uPaint, vec3(0.012, 0.014, 0.018), glass);
  paint = mix(paint, vec3(0.03, 0.012, 0.01), accent);
  vec3 col = paint * (uSunCol * ndl * 0.3 + uSkyAmb * (0.55 + 0.45 * N.y) + uBounce * max(-N.y, 0.0) * 0.35);
  // Rim: the silhouette's edges catch the sun when it is behind the craft, and the sky otherwise.
  col += uSunCol * fres * (0.05 + 1.4 * back) * (0.35 + 0.65 * smoothstep(-0.5, 0.6, dot(N, S)));
  col += uSkyAmb * fres * 0.35;
  // Sheen on the hull, a hard glint on the canopy and the sensor domes.
  vec3 H = normalize(S + V);
  float nh = max(dot(N, H), 0.0);
  col += uSunCol * (pow(nh, 40.0) * 0.18 + glass * (pow(nh, 400.0) * 6.0 + fres * 0.25) + accent * pow(nh, 120.0) * 1.5);
  col += accent * vec3(0.9, 0.12, 0.05) * 0.35 * uLights;
  col = mix(col, skyFog(-V), fogFactor(dist * uFogScale));
  gl_FragColor = vec4(col, 1.0);
}
`;

const WING_VERT = /* glsl */ `
attribute vec4 aWing; // side (+1 right, -1 left), pair (0 front, 1 hind), time offset in the shutter, weight
uniform float uTime;
uniform float uFreq;
uniform float uAmp;
uniform float uRest;
uniform vec3 uHinge[2];
uniform vec2 uSize[2]; // span, chord
uniform float uPhase[2];
varying vec2 vSC;
varying vec3 vW;
varying vec3 vN;
varying float vWeight;
const float TAU = 6.28318530718;
void main() {
  float side = aWing.x;
  int pair = int(aWing.y + 0.5);
  float ph = TAU * uFreq * (uTime + aWing.z) + uPhase[pair];
  float theta = uRest + uAmp * sin(ph);
  // The wing feathers through the stroke: trailing edge down on the downstroke, up on the upstroke.
  float tw = 0.32 * cos(ph);
  vec2 size = uSize[pair];
  float s = position.x;
  float c = position.y;
  vec3 spanDir = vec3(side * cos(theta), sin(theta), 0.0);
  // Feathering grows toward the tip; the wing also flexes a little along its span.
  float twist = tw * (0.35 + 0.65 * s);
  vec3 chordDir = normalize(vec3(0.0, -sin(twist), cos(twist)));
  vec3 bend = vec3(0.0, -cos(ph) * 0.06 * s * s * size.x, 0.0);
  vec3 h = uHinge[pair];
  h.x *= side;
  vec3 p = h + spanDir * (s * size.x) + chordDir * (c * size.y) + bend;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * cross(spanDir, chordDir));
  vSC = vec2(s, c);
  vWeight = aWing.w;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const WING_FRAG = /* glsl */ `
uniform vec3 uSkyAmb;
uniform float uFogScale;
uniform vec3 uMembrane;
varying vec2 vSC;
varying vec3 vW;
varying vec3 vN;
varying float vWeight;
${SKY_GLSL}

// Chord of the wing outline at span s (fraction of the full chord): narrow root, broad middle, rounded tip.
float chordAt(float s) {
  float root = 0.34 + 0.66 * smoothstep(0.0, 0.3, s);
  float tip = sqrt(max(0.0, 1.0 - pow(max(s - 0.5, 0.0) / 0.5, 2.0)));
  return root * tip;
}

float aaLine(float x, float width) {
  float d = abs(fract(x) - 0.5);
  float fw = fwidth(x);
  // Lines thinner than a pixel fade to their average instead of shimmering.
  float cover = clamp(width / max(fw, 1e-4), 0.0, 1.0);
  return (1.0 - smoothstep(width * 0.5, width * 0.5 + fw, d * 1.0)) * cover + (1.0 - cover) * width * 0.6;
}

void main() {
  float s = vSC.x;
  float c = vSC.y;
  float w = chordAt(s);
  float edge = w - c;
  float fwE = fwidth(edge) + 1e-4;
  float inside = smoothstep(-fwE, fwE, edge) * smoothstep(0.0, fwidth(s) + 0.004, s - 0.002);
  if (inside < 0.01) discard;
  float rc = c / max(w, 1e-3);
  // Structure: the leading-edge spar, long veins, cross veins, the dark spot near the tip.
  float spar = 1.0 - smoothstep(0.06, 0.06 + fwidth(c) * 1.5 + 0.02, c);
  float veins = max(aaLine(rc * 3.0, 0.05), aaLine(s * 26.0 + rc * 1.5, 0.06) * 0.7);
  float stigma = smoothstep(0.76, 0.78, s) * (1.0 - smoothstep(0.87, 0.89, s)) * (1.0 - smoothstep(0.2, 0.24, rc));
  float trail = smoothstep(-fwE * 2.5, 0.0, -edge + 0.05);
  float solid = clamp(max(max(spar, stigma), trail * 0.6), 0.0, 1.0);

  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 S = uSunDir;
  vec3 N = normalize(vN);
  float back = pow(max(dot(-V, S), 0.0), 6.0);
  float nv = abs(dot(N, V));
  // Membrane: smoky, with the sun glowing amber through it and a faint thin-film sheen.
  vec3 film = 0.5 + 0.5 * cos(6.2831 * (nv * 1.4 + vec3(0.0, 0.33, 0.67)));
  vec3 mem = uMembrane * (uSkyAmb * 0.8 + uSunCol * 0.04 * abs(dot(N, S)));
  mem += vec3(1.0, 0.62, 0.28) * uSunCol * 0.05 * back * (1.0 - veins * 0.6);
  mem += film * uSunCol * 0.012 * pow(1.0 - nv, 2.0);
  vec3 dark = vec3(0.015, 0.012, 0.01) * (1.0 + uSkyAmb * 2.0) + uSunCol * 0.03 * back;
  vec3 col = mix(mem, dark, max(solid, veins * 0.75));
  float a = mix(0.2, 0.95, max(solid, veins * 0.55)) * inside * vWeight;
  col = mix(col, skyFog(-V), fogFactor(dist * uFogScale));
  gl_FragColor = vec4(col * a, a);
}
`;

const LIGHT_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aPhase;
uniform float uTime;
uniform float uPxScale;
uniform float uLights;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(-mv.z, 1.0);
  // Steady red and green, a white strobe on the tail.
  float strobe = aPhase < 0.0 ? 1.0 : step(fract(uTime * 0.8 + aPhase), 0.08);
  vColor = aColor * strobe * uLights;
  gl_PointSize = max(2.5, 0.7 * uPxScale / d);
  gl_Position = projectionMatrix * mv;
}
`;

const LIGHT_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r * 4.0), 1.0);
}
`;

type Part = { geo: THREE.BufferGeometry; kind: number };

/** Merge indexed geometries (position, normal) into one, tagging each part's vertices with a kind. */
function merge(parts: Part[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const p of parts) {
    vCount += p.geo.getAttribute("position").count;
    iCount += p.geo.getIndex()?.count ?? p.geo.getAttribute("position").count;
  }
  const pos = new Float32Array(vCount * 3);
  const nrm = new Float32Array(vCount * 3);
  const kind = new Float32Array(vCount);
  const index = new Uint32Array(iCount);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    const pa = p.geo.getAttribute("position");
    const na = p.geo.getAttribute("normal");
    for (let i = 0; i < pa.count; i++) {
      pos[(vo + i) * 3] = pa.getX(i);
      pos[(vo + i) * 3 + 1] = pa.getY(i);
      pos[(vo + i) * 3 + 2] = pa.getZ(i);
      nrm[(vo + i) * 3] = na.getX(i);
      nrm[(vo + i) * 3 + 1] = na.getY(i);
      nrm[(vo + i) * 3 + 2] = na.getZ(i);
      kind[vo + i] = p.kind;
    }
    const idx = p.geo.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index[io + i] = idx.getX(i) + vo;
    else for (let i = 0; i < pa.count; i++) index[io + i] = i + vo;
    io += idx ? idx.count : pa.count;
    vo += pa.count;
    p.geo.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** The fuselage as one lathe: nose, cockpit pod, neck, wing-root section, waist, seven ringed tail segments. */
function fuselage(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const add = (r: number, z: number) => pts.push(new THREE.Vector2(Math.max(r, 0.0001), z));
  // Lathe runs along +Y from the nose (low y) to the tail; it becomes -Z → +Z after the rotation.
  add(0, -14.6);
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    add(1.75 * Math.sin(a), -14.6 + 2.5 * (1 - Math.cos(a)));
  }
  add(1.7, -11.4);
  add(1.45, -10.5);
  add(1.05, -9.9);
  add(1.35, -9.3);
  add(1.95, -8.2);
  add(2.1, -6.8);
  add(2.0, -5.2);
  add(1.7, -4.0);
  add(1.0, -3.0);
  let z = -3.0;
  for (let k = 0; k < 7; k++) {
    const r = 1.08 - k * 0.095;
    const len = 2.45 - k * 0.05;
    add(r * 0.78, z + 0.05);
    add(r * 1.02, z + len * 0.25);
    add(r, z + len * 0.6);
    add(r * 0.92, z + len * 0.92);
    z += len;
  }
  add(0.34, z + 0.25);
  add(0.18, z + 0.6);
  add(0, z + 0.75);
  const g = new THREE.LatheGeometry(pts, 18);
  g.rotateX(Math.PI / 2);
  // A deeper, slightly flattened section, and a tail that sweeps up a little at the end.
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    let y = p.getY(i);
    const zz = p.getZ(i);
    y *= 1.08;
    if (zz > 4) y += (zz - 4) * (zz - 4) * 0.011;
    p.setXYZ(i, x * 0.9, y, zz);
  }
  g.computeVertexNormals();
  return g;
}

export type CraftLook = { flapTime: number; lights: number };

export class Craft {
  readonly root = new THREE.Group();
  readonly wingUniforms: Record<string, THREE.IUniform>;
  private body: THREE.Mesh;
  private wings: THREE.Mesh;
  private lights: THREE.Points;
  private bodyMat: THREE.ShaderMaterial;
  private wingMat: THREE.ShaderMaterial;
  private lightMat: THREE.ShaderMaterial;
  private wingGeo: THREE.InstancedBufferGeometry;
  private samples = 0;

  constructor(atmosphere: AtmosphereUniforms, view: { uPxScale: { value: number } }, samples: number) {
    const parts: Part[] = [{ geo: fuselage(), kind: 0 }];
    const canopy = new THREE.SphereGeometry(1.25, 18, 12);
    canopy.scale(1, 0.78, 1.65);
    canopy.translate(0, 0.78, -12.0);
    parts.push({ geo: canopy, kind: 1 });
    for (const sx of [-1, 1]) {
      const eye = new THREE.SphereGeometry(0.62, 12, 8);
      eye.translate(sx * 1.2, 0.05, -12.9);
      parts.push({ geo: eye, kind: 2 });
      // Twin tail fins, raked back and out.
      const fin = new THREE.BoxGeometry(0.14, 1.7, 2.3);
      fin.translate(0, 0.85, 0);
      fin.rotateZ(-sx * 0.62);
      fin.rotateX(-0.35);
      fin.translate(sx * 0.2, 1.15, 14.6);
      parts.push({ geo: fin, kind: 0 });
      // Landing skids folded under the wing-root section.
      for (const zz of [-7.4, -4.6]) {
        const strut = new THREE.CylinderGeometry(0.17, 0.17, 1.9, 6);
        strut.rotateZ(sx * 0.5);
        strut.translate(sx * 1.25, -2.05, zz);
        parts.push({ geo: strut, kind: 0 });
      }
      const rail = new THREE.CylinderGeometry(0.2, 0.2, 6.4, 6);
      rail.rotateX(Math.PI / 2);
      rail.translate(sx * 1.7, -2.85, -5.6);
      parts.push({ geo: rail, kind: 0 });
    }
    const common = { uFogScale: { value: 0.4 }, uLights: { value: 0 } };
    this.bodyMat = new THREE.ShaderMaterial({
      uniforms: { ...atmosphere, ...common, uPaint: { value: new THREE.Color(0.05, 0.045, 0.04) } },
      vertexShader: BODY_VERT,
      fragmentShader: BODY_FRAG,
    });
    this.body = new THREE.Mesh(merge(parts), this.bodyMat);
    this.body.renderOrder = 5;

    // Wings: a span × chord grid, instanced per wing and per shutter sample.
    const S = 14;
    const C = 3;
    const grid = new Float32Array((S + 1) * (C + 1) * 3);
    const idx: number[] = [];
    for (let i = 0; i <= S; i++) {
      for (let j = 0; j <= C; j++) {
        const k = i * (C + 1) + j;
        grid[k * 3] = i / S;
        grid[k * 3 + 1] = j / C;
        if (i < S && j < C) {
          const a = k;
          const b = k + C + 1;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    this.wingGeo = new THREE.InstancedBufferGeometry();
    this.wingGeo.setAttribute("position", new THREE.BufferAttribute(grid, 3));
    this.wingGeo.setIndex(idx);
    this.wingUniforms = {
      ...atmosphere,
      uFogScale: common.uFogScale,
      uTime: { value: 0 },
      uFreq: { value: 14 },
      uAmp: { value: 34 * (Math.PI / 180) },
      uRest: { value: 6 * (Math.PI / 180) },
      uHinge: { value: [new THREE.Vector3(1.05, 1.35, -7.7), new THREE.Vector3(1.05, 1.3, -5.0)] },
      uSize: { value: [new THREE.Vector2(15.5, 3.0), new THREE.Vector2(14.2, 3.6)] },
      uPhase: { value: [0, Math.PI * 0.62] },
      uMembrane: { value: new THREE.Color(0.5, 0.42, 0.34) },
    };
    this.wingMat = new THREE.ShaderMaterial({
      uniforms: this.wingUniforms,
      vertexShader: WING_VERT,
      fragmentShader: WING_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.wings = new THREE.Mesh(this.wingGeo, this.wingMat);
    this.wings.frustumCulled = false;
    this.wings.renderOrder = 6;
    this.setSamples(samples);

    // Navigation lights: red port, green starboard, a white strobe on the tail.
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-2.0, 0.9, -6.4, 2.0, 0.9, -6.4, 0, 2.2, 15.3]), 3));
    lg.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array([4, 0.25, 0.15, 0.2, 4, 0.6, 6, 6, 6]), 3));
    lg.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array([-1, -1, 0.3]), 1));
    this.lightMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPxScale: view.uPxScale, uLights: common.uLights },
      vertexShader: LIGHT_VERT,
      fragmentShader: LIGHT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lights = new THREE.Points(lg, this.lightMat);
    this.lights.frustumCulled = false;
    this.lights.renderOrder = 7;

    this.root.add(this.body, this.wings, this.lights);
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;
    this.root.name = "aircraft";
  }

  /** Motion-blur samples per wing (quality). */
  setSamples(n: number) {
    n = Math.max(1, Math.min(16, Math.round(n)));
    if (n === this.samples) return;
    this.samples = n;
    const shutter = 1 / 60;
    const data = new Float32Array(4 * n * 4);
    let k = 0;
    for (const side of [1, -1]) {
      for (const pair of [0, 1]) {
        for (let i = 0; i < n; i++) {
          data[k++] = side;
          data[k++] = pair;
          data[k++] = n === 1 ? 0 : ((i + 0.5) / n - 0.5) * shutter;
          data[k++] = n === 1 ? 1 : Math.min(1, 2.2 / n);
        }
      }
    }
    this.wingGeo.setAttribute("aWing", new THREE.InstancedBufferAttribute(data, 4));
    this.wingGeo.instanceCount = 4 * n;
  }

  /** Per frame: wing-beat clock and how much the navigation lights show (dusk and night). */
  setLook(look: CraftLook) {
    this.wingUniforms.uTime.value = look.flapTime;
    this.lightMat.uniforms.uTime.value = look.flapTime;
    this.bodyMat.uniforms.uLights.value = look.lights;
  }

  dispose() {
    this.body.geometry.dispose();
    this.bodyMat.dispose();
    this.wingGeo.dispose();
    this.wingMat.dispose();
    this.lights.geometry.dispose();
    this.lightMat.dispose();
  }
}
