import * as THREE from "three";
import { DUNE_GLSL, NOISE_GLSL, SKY_GLSL, type Shared } from "./common";

/** Grid coordinates packed densely near the centre (sinh spacing), sparse toward the horizon. */
function axis(n: number, R: number, k: number) {
  const a = new Float32Array(n + 1);
  const s = Math.sinh(k);
  for (let i = 0; i <= n; i++) {
    const u = -1 + (2 * i) / n;
    a[i] = (R * Math.sinh(k * u)) / s;
  }
  return a;
}

const DYNAMIC_GLSL = /* glsl */ `
uniform vec4 uSign;
uniform vec2 uSignDir;
uniform vec2 uSignFrom;
uniform vec4 uMound;
uniform vec4 uHole;
uniform vec4 uHole2;

float holeH(vec2 p, vec4 hole) {
  float r = distance(p, hole.xy);
  float R = hole.z;
  float rim = R * 0.42 * exp(-pow((r - R * 1.25) / (R * 0.6), 2.0));
  float pit = R * 0.9 * exp(-pow(r / (R * 0.95), 4.0));
  return hole.w * (rim - pit);
}

// Worm sign: a bulge riding ahead of the worm and the churned wake it leaves behind.
float signH(vec2 p, out float churn) {
  churn = 0.0;
  if (uSign.z < 0.001) return 0.0;
  vec2 rel = p - uSign.xy;
  float along = dot(rel, uSignDir);
  float lat = dot(rel, vec2(-uSignDir.y, uSignDir.x));
  float behind = max(-along, 0.0);
  float travelled = max(dot(uSign.xy - uSignFrom, uSignDir), 0.0);
  float inWake = 1.0 - smoothstep(travelled - 20.0, travelled + 20.0, behind);
  float bulge = along > 0.0 ? exp(-along * along / (2.0 * 15.0 * 15.0)) : exp(-along * along / (2.0 * 42.0 * 42.0));
  float wake = inWake * exp(-behind / 320.0) * smoothstep(0.0, 40.0, behind);
  float w = 15.0 + behind * 0.02;
  float across = exp(-lat * lat / (2.0 * w * w));
  float rough = 0.8 + 0.4 * vnoise(p * 0.16 + uSign.xy * 0.05);
  churn = across * max(bulge, wake * 0.85) * min(uSign.z / 4.0, 1.0);
  return uSign.z * rough * across * (bulge + 0.32 * wake);
}

float dynamicH(vec2 p, out float churn) {
  float h = signH(p, churn);
  if (abs(uMound.w) > 0.001) {
    float r = distance(p, uMound.xy);
    h += uMound.w * exp(-r * r / (2.0 * uMound.z * uMound.z));
  }
  if (uHole.w > 0.001) h += holeH(p, uHole);
  if (uHole2.w > 0.001) h += holeH(p, uHole2);
  return h;
}
`;

const VERT = /* glsl */ `
attribute float aSpacing;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vShade;
varying float vChurn;
${NOISE_GLSL}
${DUNE_GLSL}
${DYNAMIC_GLSL}
void main() {
  vec2 p = position.xz;
  float shade = 0.0;
  float tmp = 0.0;
  float h = duneHeight(p, true, shade);
  float e = max(0.4, aSpacing * 0.6);
  float hx = duneHeight(p + vec2(e, 0.0), false, tmp);
  float hz = duneHeight(p + vec2(0.0, e), false, tmp);
  float churn = 0.0;
  float c1 = 0.0;
  float d0 = dynamicH(p, churn);
  h += d0;
  hx += dynamicH(p + vec2(e, 0.0), c1);
  hz += dynamicH(p + vec2(0.0, e), c1);
  vChurn = churn;
  // Freshly churned sand is lifted out of the dune's shadow.
  shade *= 1.0 - clamp(abs(d0) * 0.25, 0.0, 1.0);
  vNormal = normalize(vec3(h - hx, e, h - hz));
  vShade = shade;
  vWorld = vec3(p.x, h, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSkyAmb;
uniform vec3 uBounce;
uniform vec2 uWind1;
uniform vec4 uThump;
uniform vec3 uSandA;
uniform vec3 uSandB;
uniform vec3 uSandPale;
uniform vec3 uShadowTint;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vShade;
varying float vChurn;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  vec3 N = normalize(vNormal);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = uSunDir;
  vec2 p = vWorld.xz;

  // Wind ripples, perpendicular to the wind, erased on steep slip faces.
  float steep = 1.0 - N.y;
  float rip = (1.0 - smoothstep(25.0, 150.0, dist)) * (1.0 - smoothstep(0.18, 0.4, steep)) * (1.0 - vChurn);
  if (rip > 0.0) {
    float ph = dot(p, uWind1) * 4.6 + vnoise(p * 0.07) * 7.0 + vnoise(p * 0.45) * 1.4;
    float sl = cos(ph) + 0.35 * cos(ph * 2.0 + 0.6);
    N = normalize(N + vec3(uWind1.x, 0.0, uWind1.y) * sl * 0.32 * rip);
  }

  // Pressure rings around the thumper.
  if (uThump.w > 0.5) {
    vec2 d = p - uThump.xy;
    float r = length(d);
    vec2 dir = d / max(r, 0.001);
    float ring = 0.0;
    for (int k = 0; k < 3; k++) {
      float age = uTime - uThump.z + float(k) * 0.7;
      if (age > 0.0) {
        float x = (r - age * 24.0) / 1.6;
        ring += sin(clamp(x, -3.14159, 3.14159)) * exp(-x * x * 0.25) * exp(-age * 0.9);
      }
    }
    ring *= 1.0 - smoothstep(30.0, 70.0, r);
    N = normalize(N + vec3(dir.x, 0.0, dir.y) * ring * 0.55);
  }

  float n1 = vnoise(p * 0.011 + 3.0);
  float n2 = vnoise(p * 0.08);
  vec3 alb = mix(uSandA, uSandB, smoothstep(0.25, 0.75, n1));
  alb *= 0.9 + 0.2 * n2;
  alb = mix(alb, uSandPale, smoothstep(0.55, 0.9, N.y) * smoothstep(8.0, 40.0, vWorld.y) * 0.3);
  // Freshly turned sand is darker and coarser.
  alb *= 1.0 - 0.32 * vChurn * (0.7 + 0.6 * vnoise(p * 0.6));

  float light = 1.0 - vShade * 0.94;
  float ndl = max(dot(N, L), 0.0);
  vec3 col = alb * uSunCol * ndl * light;
  vec3 amb = mix(uShadowTint, uSkyAmb, 0.5 + 0.5 * N.y);
  col += alb * amb;
  col += alb * uBounce * (0.5 - 0.5 * N.y);

  // Grains catching the sun.
  if (dist < 150.0) {
    vec2 cellP = p * 2.4;
    vec2 cell = floor(cellP);
    float hs = hash12(cell);
    if (hs > 0.8) {
      vec2 f = fract(cellP) - 0.5;
      float dotMask = smoothstep(0.16, 0.05, length(f));
      vec3 micro = normalize(N + (vec3(hash12(cell + 3.1), 0.5, hash12(cell + 7.7)) - 0.5) * 1.2);
      vec3 Hh = normalize(L + V);
      float g = pow(max(dot(micro, Hh), 0.0), 160.0) * dotMask * light;
      col += uSunCol * g * 1.6 * (1.0 - smoothstep(50.0, 150.0, dist));
    }
  }

  // Backlit crests glow where the sun skims them.
  float rim = pow(1.0 - max(dot(N, V), 0.0), 4.0) * pow(max(dot(-V, L), 0.0), 2.0);
  col += uSunCol * rim * 0.12 * light;

  vec3 fogC = skyColor(-V);
  col = mix(col, fogC, fogFactor(dist));
  gl_FragColor = vec4(col, 1.0);
}
`;

export type Terrain = {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  dispose: () => void;
};

export function createTerrain(shared: Shared, opts: { n: number; R: number; k: number; cx: number; cz: number }): Terrain {
  const { n, R, k, cx, cz } = opts;
  const ax = axis(n, R, k);
  const count = (n + 1) * (n + 1);
  const pos = new Float32Array(count * 3);
  const spacing = new Float32Array(count);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const idx = j * (n + 1) + i;
      pos[idx * 3] = cx + ax[i];
      pos[idx * 3 + 2] = cz + ax[j];
      const sx = ax[Math.min(i + 1, n)] - ax[Math.max(i - 1, 0)];
      const sz = ax[Math.min(j + 1, n)] - ax[Math.max(j - 1, 0)];
      spacing[idx] = Math.max(sx, sz) * 0.5;
    }
  }
  const index = new Uint32Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + (n + 1);
      const d = c + 1;
      index[o++] = a;
      index[o++] = c;
      index[o++] = b;
      index[o++] = b;
      index[o++] = c;
      index[o++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSpacing", new THREE.BufferAttribute(spacing, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));

  const uniforms: Record<string, THREE.IUniform> = {
    ...shared,
    uSign: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSignDir: { value: new THREE.Vector2(1, 0) },
    uSignFrom: { value: new THREE.Vector2(0, 0) },
    uMound: { value: new THREE.Vector4(0, 0, 10, 0) },
    uHole: { value: new THREE.Vector4(0, 0, 10, 0) },
    uHole2: { value: new THREE.Vector4(0, 0, 10, 0) },
    uThump: { value: new THREE.Vector4(0, 0, -100, 0) },
    uSandA: { value: new THREE.Color("#c47b40") },
    uSandB: { value: new THREE.Color("#d8955a") },
    uSandPale: { value: new THREE.Color("#ecc796") },
    uShadowTint: { value: new THREE.Color("#3b3550") },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
