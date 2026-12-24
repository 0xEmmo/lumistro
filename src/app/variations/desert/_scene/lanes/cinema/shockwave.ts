import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, perFrame } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import type { StampKind } from "../../core/ground";
import type { Ground } from "./path";
import type { SandSink } from "./wormSand";

/*
 * The dust shockwave when the worm breaks the surface (#4): a ring wall of dust that races out over the dunes and
 * rises as it slows, dust and grains thrown off its front, a crater stamped at the breach and ripples stamped into
 * the sand as the wave passes. Up to three run at once (breach, dive, a hunt catch).
 */

export interface Stamper {
  stamp(kind: StampKind, x: number, z: number, radius: number, strength?: number, angle?: number): boolean;
}

const AROUND = 120;
const ROWS = 6;
const MAX = 3;

const VERT = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform float uHeight;
attribute float aAround;
attribute float aRow;
attribute float aGround;
varying vec3 vWorld;
varying vec2 vQ;
void main() {
  float a = aAround * 6.28318;
  float lean = 1.0 + aRow * 0.1;
  vec3 p = vec3(uCenter.x + cos(a) * uRadius * lean, aGround + aRow * uHeight, uCenter.z + sin(a) * uRadius * lean);
  vWorld = p;
  vQ = vec2(aAround, aRow);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uAge;
uniform float uLife;
uniform float uSeed;
uniform vec3 uDust;
uniform float uFogScale;
varying vec3 vWorld;
varying vec2 vQ;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  float a = vQ.x;
  float v = vQ.y;
  // Billowing dust: noise scrolled up the wall, torn into lobes around the ring.
  float n1 = vnoise(vec2(a * 46.0 + uSeed, v * 2.2 - uAge * 0.9));
  float n2 = vnoise(vec2(a * 130.0 + uSeed * 3.0, v * 6.0 - uAge * 1.7));
  float n = n1 * 0.65 + n2 * 0.35;
  float lobes = 0.6 + 0.4 * vnoise(vec2(a * 14.0 + uSeed, 2.0));
  float top = 1.0 - smoothstep(0.25 * lobes, 0.95 * lobes, v + (n - 0.5) * 0.45);
  float dens = smoothstep(0.22, 0.72, n) * top * smoothstep(0.0, 0.08, v + 0.04);
  dens *= 1.0 - smoothstep(uLife * 0.4, uLife, uAge);
  dens *= smoothstep(0.0, 0.08, uAge);
  if (dens < 0.004) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 4.0);
  vec3 col = uDust * (0.28 + uSunCol * 0.08 * (0.6 + 0.4 * v) + uSunCol * fwd * 0.5);
  col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, dens * 0.8);
}
`;

type Wave = {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  ground: Float32Array;
  attr: THREE.BufferAttribute;
  x: number;
  y: number;
  z: number;
  R: number;
  start: number;
  life: number;
  max: number;
  strength: number;
  stamped: number;
  live: boolean;
};

export class Shockwave {
  readonly group = new THREE.Group();
  private geoBase: THREE.BufferGeometry;
  private waves: Wave[] = [];

  constructor(atmosphere: AtmosphereUniforms) {
    const n = (AROUND + 1) * (ROWS + 1);
    const around = new Float32Array(n);
    const row = new Float32Array(n);
    const index: number[] = [];
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= AROUND; i++) {
        around[j * (AROUND + 1) + i] = i / AROUND;
        row[j * (AROUND + 1) + i] = j / ROWS;
      }
    }
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < AROUND; i++) {
        const a = j * (AROUND + 1) + i;
        const b = a + 1;
        const c = a + AROUND + 1;
        const d = c + 1;
        index.push(a, b, c, b, d, c);
      }
    }
    this.geoBase = new THREE.BufferGeometry();
    this.geoBase.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geoBase.setAttribute("aAround", new THREE.BufferAttribute(around, 1));
    this.geoBase.setAttribute("aRow", new THREE.BufferAttribute(row, 1));
    this.geoBase.setIndex(index);
    for (let k = 0; k < MAX; k++) {
      const geo = this.geoBase.clone();
      const ground = new Float32Array(n);
      const attr = new THREE.BufferAttribute(ground, 1).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("aGround", attr);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...atmosphere,
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uHeight: { value: 1 },
          uAge: { value: 0 },
          uLife: { value: 3 },
          uSeed: { value: k * 17.3 },
          uDust: { value: new THREE.Color("#c99a66") },
          uFogScale: { value: 1 },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.visible = false;
      this.group.add(mesh);
      this.waves.push({ mesh, mat, ground, attr, x: 0, y: 0, z: 0, R: 1, start: 0, life: 3, max: 9, strength: 1, stamped: 0, live: false });
    }
  }

  /** Start a wave at a ground point. R is the worm's radius; strength 1 is a full breach. */
  trigger(x: number, y: number, z: number, R: number, time: number, strength = 1, fogScale = 1, stamper?: Stamper) {
    let w = this.waves.find((v) => !v.live);
    if (!w) w = this.waves.reduce((a, b) => (a.start < b.start ? a : b));
    w.x = x;
    w.y = y;
    w.z = z;
    w.R = R;
    w.start = time;
    w.strength = strength;
    w.life = 2.6 + 1.2 * strength;
    w.max = R * (5 + 5 * strength);
    w.stamped = 0;
    w.live = true;
    w.mesh.visible = true;
    w.mat.uniforms.uFogScale.value = fogScale;
    w.mat.uniforms.uLife.value = w.life;
    (w.mat.uniforms.uCenter.value as THREE.Vector3).set(x, y, z);
    // Pit depth is about 0.9 x strength x radius: keep it a few metres for a full breach.
    stamper?.stamp("crater", x, z, R * 1.35, 0.32 * strength);
  }

  get active() {
    return this.waves.some((w) => w.live);
  }

  /** Grow the waves, hug the dunes, throw dust off the fronts and stamp ripples as they pass. */
  update(time: number, dt: number, ground: Ground, sink: SandSink | null, rate: number, stamper?: Stamper) {
    for (const w of this.waves) {
      if (!w.live) continue;
      const age = time - w.start;
      if (age > w.life || age < 0) {
        w.live = false;
        w.mesh.visible = false;
        continue;
      }
      const grow = 1 - Math.exp(-age / 0.55);
      const radius = w.R * 1.2 + (w.max - w.R * 1.2) * grow;
      const height = w.R * (0.35 + 1.5 * (1 - Math.exp(-age / 0.9))) * (0.6 + 0.4 * w.strength);
      const u = w.mat.uniforms;
      u.uRadius.value = radius;
      u.uHeight.value = height;
      u.uAge.value = age;
      // Conform the foot of the wall to the dunes.
      const g = w.ground;
      for (let i = 0; i <= AROUND; i++) {
        const a = (i / AROUND) * Math.PI * 2;
        const h = ground(w.x + Math.cos(a) * radius, w.z + Math.sin(a) * radius) - 0.5;
        for (let j = 0; j <= ROWS; j++) g[j * (AROUND + 1) + i] = h;
      }
      w.attr.needsUpdate = true;
      // Ripples left in the sand where the front has passed.
      const marks = [2.2, 4, 6.5];
      if (stamper && w.stamped < marks.length && radius > w.R * marks[w.stamped]) {
        // Ripple height is about 0.07 x strength x radius: hold it near a metre and a half at any size.
        stamper.stamp("shockwave", w.x, w.z, radius, Math.min(0.9, 1.5 / (radius * 0.07)) * w.strength);
        w.stamped++;
      }
      if (!sink || dt <= 0) continue;
      const speed = ((w.max - w.R * 1.2) * Math.exp(-age / 0.55)) / 0.55;
      const fade = 1 - age / w.life;
      for (let k = perFrame(120 * rate * fade * w.strength, dt); k > 0; k--) {
        const a = Math.random() * Math.PI * 2;
        const ox = Math.cos(a);
        const oz = Math.sin(a);
        const x = w.x + ox * radius;
        const z = w.z + oz * radius;
        const y = ground(x, z);
        const dust = Math.random() < 0.55;
        if (dust) {
          sink.emit(time - Math.random() * dt, x, y + Math.random() * 1.5, z, ox * speed * 0.35, 1 + Math.random() * 4, oz * speed * 0.35, 2.5 + Math.random() * 2.5, (w.R * 0.25 + Math.random() * w.R * 0.35) * (0.6 + 0.4 * w.strength), 1, 1.2, 0.7);
        } else {
          sink.emit(time - Math.random() * dt, x, y + 0.3, z, ox * speed * 0.6, 3 + Math.random() * 6, oz * speed * 0.6, 0.8 + Math.random() * 0.8, 0.25 + Math.random() * 0.35, 0, 0.8, 0.9);
        }
      }
    }
  }

  clear() {
    for (const w of this.waves) {
      w.live = false;
      w.mesh.visible = false;
    }
  }

  dispose() {
    this.geoBase.dispose();
    for (const w of this.waves) {
      w.mesh.geometry.dispose();
      w.mat.dispose();
    }
  }
}
