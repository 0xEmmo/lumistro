import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, type Shared } from "./common";

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  vec4 clip = projectionMatrix * viewMatrix * wp;
  gl_Position = clip.xyww;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uMoon1;
uniform vec3 uMoon2;
uniform float uSunRadius;
uniform float uTime;
varying vec3 vDir;
${NOISE_GLSL}
${SKY_GLSL}

vec3 moon(vec3 dir, vec3 m, float rad, vec3 col) {
  float c = dot(dir, m);
  float ang = acos(clamp(c, -1.0, 1.0));
  if (ang > rad * 1.2) return col;
  vec3 right = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, m);
  vec2 q = vec2(dot(dir, right), dot(dir, up)) / rad;
  float r2 = dot(q, q);
  float z = sqrt(max(1.0 - r2, 0.0));
  vec3 n = normalize(right * q.x + up * q.y - m * z);
  float lit = smoothstep(-0.05, 0.25, dot(n, uSunDir));
  float crater = 0.85 + 0.15 * vnoise(q * 3.0 + m.xy * 40.0);
  float edge = 1.0 - smoothstep(0.92, 1.0, sqrt(r2));
  vec3 moonCol = vec3(1.0, 0.97, 0.93) * (0.12 + 0.75 * lit) * crater;
  return mix(col, max(col, moonCol * (0.55 + 0.45 * col)), edge * 0.5);
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyColor(dir);
  float mu = dot(dir, uSunDir);
  float ang = acos(clamp(mu, -1.0, 1.0));
  float disc = 1.0 - smoothstep(uSunRadius * 0.94, uSunRadius * 1.04, ang);
  float limb = 0.7 + 0.3 * sqrt(max(1.0 - pow(ang / uSunRadius, 2.0), 0.0));
  col += vec3(1.0, 0.86, 0.66) * disc * limb * 10.0;
  col += vec3(1.0, 0.82, 0.58) * exp(-ang / 0.014) * 1.4;
  col = moon(dir, uMoon1, 0.021, col);
  col = moon(dir, uMoon2, 0.012, col);
  // A little dust in the air so the gradient never bands.
  col *= 0.985 + 0.03 * hash12(gl_FragCoord.xy + fract(uTime) * 91.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSky(shared: Shared) {
  const geo = new THREE.SphereGeometry(4000, 48, 24);
  const uniforms: Record<string, THREE.IUniform> = {
    ...shared,
    uMoon1: { value: new THREE.Vector3() },
    uMoon2: { value: new THREE.Vector3() },
    uSunRadius: { value: 0.03 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    mesh,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------- grade */

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POST_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uRes;
uniform float uTime;
uniform float uExposure;
uniform float uHorizonY;
uniform float uShimmer;
uniform float uFade;
uniform vec3 uSunScreen;
uniform float uSunRadiusUV;
varying vec2 vUv;
${NOISE_GLSL}

// How much of the sun's disc is clear, read from the frame itself, so the worm can eclipse it.
float sunClear() {
  vec2 s = uSunScreen.xy;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  vec2 r = vec2(uSunRadiusUV * uRes.y / uRes.x, uSunRadiusUV);
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236;
    float k = i < 6 ? 0.3 : 0.7;
    vec2 o = vec2(cos(a + k), sin(a + k)) * r * k;
    vec3 c = texture2D(tScene, s + o).rgb;
    sum += dot(c, vec3(0.2126, 0.7152, 0.0722));
  }
  return smoothstep(1.5, 9.0, sum / 12.0);
}

vec3 aces(vec3 x) {
  const float a = 2.51; const float b = 0.03; const float c = 2.43; const float d = 0.59; const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vUv;
  // Heat shimmer hugging the horizon.
  float band = exp(-pow((uv.y - uHorizonY) * 9.0, 2.0));
  vec2 q = uv * vec2(uRes.x / uRes.y, 1.0);
  vec2 off = vec2(vnoise(q * vec2(26.0, 90.0) + vec2(0.0, uTime * 2.2)) - 0.5, vnoise(q * vec2(30.0, 70.0) - vec2(uTime * 1.7, 0.0)) - 0.5);
  uv += off * band * uShimmer * 0.004;

  vec3 col = texture2D(tScene, uv).rgb * uExposure;
  vec2 sd = (vUv - uSunScreen.xy) * vec2(uRes.x / uRes.y, 1.0);
  float sr = length(sd);
  float sv = uSunScreen.z > 0.001 ? uSunScreen.z * sunClear() : 0.0;
  // Glow spreads over the bright sky; dark shapes in front of the sun keep their silhouette.
  float key = mix(0.3, 1.0, smoothstep(0.25, 1.1, dot(col, vec3(0.2126, 0.7152, 0.0722))));
  col += vec3(1.0, 0.8, 0.55) * sv * key * (0.85 * exp(-sr / 0.032) + 0.36 * exp(-sr / 0.15) + 0.12 * exp(-sr / 0.55));
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(0.9, 0.94, 1.1), (1.0 - smoothstep(0.0, 0.45, l)) * 0.4);
  col = mix(col, col * vec3(1.05, 1.0, 0.92), smoothstep(0.5, 1.0, l) * 0.35);
  vec2 c = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col *= mix(0.72, 1.0, smoothstep(1.15, 0.3, length(c)));
  col = toSRGB(col) * uFade;
  col += (hash12(vUv * uRes + fract(uTime * 7.0) * 113.0) - 0.5) * 0.04;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createPost() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const uniforms: Record<string, THREE.IUniform> = {
    tScene: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uHorizonY: { value: 0.4 },
    uShimmer: { value: 1 },
    uFade: { value: 1 },
    uSunScreen: { value: new THREE.Vector3(0.5, 0.5, 0) },
    uSunRadiusUV: { value: 0.036 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    scene,
    camera,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
