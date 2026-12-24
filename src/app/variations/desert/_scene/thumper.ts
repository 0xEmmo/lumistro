import * as THREE from "three";
import { SKY_GLSL } from "./common";
import type { AtmosphereUniforms } from "./core/atmosphere";
import type { ViewUniforms } from "./core/types";

const VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSkyAmb;
uniform float uEmissive;
varying vec3 vWorld;
varying vec3 vN;
${SKY_GLSL}
void main() {
  vec3 N = normalize(vN);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 40.0);
  vec3 col = uColor * (uSunCol * ndl * 0.6 + uSkyAmb * 1.3) + uSunCol * spec * 0.25;
  col += uColor * uEmissive;
  col = mix(col, skyFog(-V), fogFactor(dist));
  gl_FragColor = vec4(col, 1.0);
}
`;

const GLOW_VERT = /* glsl */ `
uniform float uPxScale;
uniform float uGlow;
varying float vI;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(8.0 * uPxScale / max(-mv.z, 0.1), 13.0, 96.0) * (0.8 + 0.3 * uGlow);
  vI = uGlow;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
varying float vI;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = exp(-r * r * 26.0) * 0.9 + exp(-r * r * 260.0) * 1.6;
  a *= smoothstep(0.5, 0.4, r) * (0.35 + 0.65 * vI);
  gl_FragColor = vec4(vec3(1.0, 0.4, 0.07) * a * 1.5, a);
}
`;

/** A spike-and-piston thumper, about four units tall. */
export class Thumper {
  readonly group = new THREE.Group();
  private piston: THREE.Mesh;
  private beacon: THREE.Mesh;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.ShaderMaterial[] = [];
  private beaconMat: THREE.ShaderMaterial;
  private glowGeo: THREE.BufferGeometry;
  private glowMat: THREE.ShaderMaterial;
  readonly glowUniforms: { uPxScale: THREE.IUniform<number>; uGlow: THREE.IUniform<number> };
  plantedAt = 0;
  lastThump = -10;

  constructor(atmosphere: AtmosphereUniforms, view: ViewUniforms) {
    const metal = this.mat(atmosphere, "#3b342e", 0);
    const brass = this.mat(atmosphere, "#8a6a42", 0);
    this.beaconMat = this.mat(atmosphere, "#ff7a1a", 2.5);
    const add = (geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, y: number, rot?: [number, number, number]) => {
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      this.group.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(0.16, 0.06, 3.6, 8), metal, 0.4);
    add(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 12), brass, 2.6);
    this.piston = add(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 12), metal, 3.5);
    this.beacon = add(new THREE.SphereGeometry(0.16, 10, 8), this.beaconMat, 4.15);
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6);
      this.geos.push(leg);
      const m = new THREE.Mesh(leg, metal);
      const a = (i / 3) * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.75, 1.0, Math.sin(a) * 0.75);
      m.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
      this.group.add(m);
    }
    // A soft beacon glow, so the device reads as a point of light from a long way off.
    this.glowUniforms = { uPxScale: view.uPxScale, uGlow: { value: 0 } };
    this.glowGeo = new THREE.BufferGeometry();
    this.glowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 4.3, 0]), 3));
    this.glowMat = new THREE.ShaderMaterial({
      uniforms: this.glowUniforms,
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const glow = new THREE.Points(this.glowGeo, this.glowMat);
    glow.frustumCulled = false;
    glow.renderOrder = 7;
    this.group.add(glow);
    this.group.scale.setScalar(1.7);
    this.group.visible = false;
  }

  private mat(atmosphere: AtmosphereUniforms, color: string, emissive: number) {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        ...atmosphere,
        uColor: { value: new THREE.Color(color) },
        uEmissive: { value: emissive },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mats.push(m);
    return m;
  }

  /** Piston stroke: a sharp drop on each beat, then a slow lift. */
  animate(time: number, period: number) {
    const since = time - this.plantedAt;
    const drop = Math.min(since / 0.35, 1);
    this.group.position.y = this.groundY + (1 - drop * drop) * 6;
    const phase = Math.min(Math.max((time - this.lastThump) / period, 0), 1);
    const stroke = phase < 0.12 ? phase / 0.12 : 1 - (phase - 0.12) / 0.88;
    this.piston.position.y = 3.5 - (1 - stroke) * 0.05 - stroke * 0.55;
    const flash = Math.max(0, 1 - phase * 4);
    (this.beaconMat.uniforms.uEmissive as THREE.IUniform<number>).value = 1.2 + 3 * flash;
    this.glowUniforms.uGlow.value = Math.min(drop, 1) * (0.25 + 0.75 * flash);
    this.beacon.visible = true;
  }

  groundY = 0;

  place(x: number, y: number, z: number, time: number) {
    this.groundY = y - 0.6;
    this.group.position.set(x, y + 6, z);
    this.group.rotation.y = Math.random() * Math.PI;
    this.plantedAt = time;
    this.group.visible = true;
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.glowGeo.dispose();
    this.glowMat.dispose();
  }
}
