import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, smoothstep, type Shared } from "./common";
import type { Worm } from "./worm";

/* Sheets of sand pouring off the worm's flanks: two ribbons that hang from the body to the dune,
   with streaks that stretch as the sand accelerates and tear into strands near the ground. */

const VERT = /* glsl */ `
attribute float aPour;
attribute vec3 aCoord;
varying float vPour;
varying vec3 vCoord;
varying vec3 vWorld;
void main() {
  vPour = aPour;
  vCoord = aCoord;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uDust;
uniform float uFogScale;
varying float vPour;
varying vec3 vCoord;
varying vec3 vWorld;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  if (vPour < 0.003) discard;
  // vCoord: x = distance along the body, y = 0 at the lip to 1 at the sand, z = drop height.
  float fallen = vCoord.y * vCoord.z;
  float tau = sqrt(max(fallen, 0.0));
  float x = vCoord.x;
  float n1 = vnoise(vec2(x * 0.42, tau * 1.25 - uTime * 2.3));
  float n2 = vnoise(vec2(x * 1.9 + 5.0, tau * 3.4 - uTime * 4.6));
  float n = n1 * 0.6 + n2 * 0.4;
  float tear = mix(0.2, 0.58, vCoord.y);
  float sheet = smoothstep(tear, tear + 0.32, n);
  float a = vPour * sheet;
  a *= smoothstep(0.0, 0.05, vCoord.y) * (1.0 - smoothstep(0.5, 1.0, vCoord.y));
  if (a < 0.004) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  vec3 col = uDust * (0.3 + uSunCol * 0.075 + uSunCol * fwd * 0.45);
  col = mix(col, hazeColor(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, a * 0.82);
}
`;

export class Curtain {
  readonly mesh: THREE.Mesh;
  /** How hard sand is pouring from each ring, 0 to 1, for dust at the foot of the sheet. */
  readonly pour: Float32Array;
  /** Where each ring's sheet meets the sand. */
  readonly base: Float32Array;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private pos: Float32Array;
  private pourV: Float32Array;
  private coord: Float32Array;
  private n: number;

  constructor(shared: Shared, rings: number) {
    this.n = rings;
    const verts = rings * 2 * 2;
    this.pos = new Float32Array(verts * 3);
    this.pourV = new Float32Array(verts);
    this.coord = new Float32Array(verts * 3);
    this.pour = new Float32Array(rings);
    this.base = new Float32Array(rings * 3);
    const index: number[] = [];
    for (let side = 0; side < 2; side++) {
      const off = side * rings * 2;
      for (let i = 0; i < rings - 1; i++) {
        const a = off + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        index.push(a, b, c, b, d, c);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aPour", new THREE.BufferAttribute(this.pourV, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aCoord", new THREE.BufferAttribute(this.coord, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uDust: { value: new THREE.Color("#c99a66") },
        uFogScale: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  setFogScale(v: number) {
    (this.mat.uniforms.uFogScale as THREE.IUniform<number>).value = v;
  }

  hide() {
    this.mesh.visible = false;
    this.pour.fill(0);
  }

  update(worm: Worm, ground: (x: number, z: number) => number, camRight: THREE.Vector3) {
    const run = worm.run;
    if (!run) {
      this.hide();
      return;
    }
    this.mesh.visible = true;
    const { NR } = worm;
    const n = Math.min(this.n, NR);
    const sp = worm.spine;
    const L = run.bodyLength;
    const T = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const s = i / (NR - 1);
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, NR - 1);
      T.set(sp[i1 * 3] - sp[i0 * 3], sp[i1 * 3 + 1] - sp[i0 * 3 + 1], sp[i1 * 3 + 2] - sp[i0 * 3 + 2]).normalize();
      side.crossVectors(T, up);
      const flat = side.length();
      side.normalize();
      // Where the body is near vertical the flanks are ambiguous: hang the sheets toward the viewer's sides.
      side.lerp(camRight, 1 - smoothstep(0.25, 0.55, flat)).normalize();
      const cx = sp[i * 3];
      const cy = sp[i * 3 + 1];
      const cz = sp[i * 3 + 2];
      const r = worm.ringRadius[i];

      // Sand pours hardest just after a stretch of body leaves the dune, then thins to a trickle.
      const u = worm.headU - L * (1 - s);
      const since = (u - run.uEmerge) / run.speed;
      let pour = u > run.uEmerge && u < run.uDive ? smoothstep(0, 0.3, since) * (0.22 + 0.78 * Math.exp(-since / 1.9)) : 0;
      pour *= smoothstep(0.02, 0.16, s) * (1 - smoothstep(0.93, 0.99, s));

      for (let k = 0; k < 2; k++) {
        const sgn = k === 0 ? 1 : -1;
        const tx = cx + side.x * r * 0.7 * sgn;
        const ty = cy - r * 0.42;
        const tz = cz + side.z * r * 0.7 * sgn;
        const g = ground(tx, tz);
        const drop = Math.max(ty - g, 0);
        const spread = Math.min(drop * 0.14, r * 1.2);
        const bx = tx + side.x * spread * sgn;
        const bz = tz + side.z * spread * sgn;
        const by = Math.min(ground(bx, bz), ty);
        const p = drop > r * 0.25 ? pour : 0;
        const vi = (k * n + i) * 2;
        this.pos[vi * 3] = tx;
        this.pos[vi * 3 + 1] = ty;
        this.pos[vi * 3 + 2] = tz;
        this.pos[vi * 3 + 3] = bx;
        this.pos[vi * 3 + 4] = by;
        this.pos[vi * 3 + 5] = bz;
        this.pourV[vi] = p;
        this.pourV[vi + 1] = p;
        const along = s * L + k * 37;
        this.coord[vi * 3] = along;
        this.coord[vi * 3 + 1] = 0;
        this.coord[vi * 3 + 2] = drop;
        this.coord[vi * 3 + 3] = along;
        this.coord[vi * 3 + 4] = 1;
        this.coord[vi * 3 + 5] = drop;
        if (k === 0) {
          this.pour[i] = drop > r * 0.25 ? pour : 0;
          this.base[i * 3] = bx;
          this.base[i * 3 + 1] = by;
          this.base[i * 3 + 2] = bz;
        }
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aPour.needsUpdate = true;
    this.geo.attributes.aCoord.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
