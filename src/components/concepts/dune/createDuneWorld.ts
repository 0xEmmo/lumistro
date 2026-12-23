import * as THREE from "three";
import { capDpr, prefersReducedMotion, watchVisibility } from "@/lib/motion";

export type DuneHandle = {
  summon: () => void;
  dispose: () => void;
};

const SAND_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uPointer;
uniform float uWind;
uniform vec4 uRings[6];
uniform float uWorm;
uniform float uWormOn;
uniform float uShake;
uniform float uNear;
uniform float uWormZ;
uniform float uSpan;
uniform float uWormAmp;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHeight;
varying float vRidge;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  float a = hash(i); float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}
float fbm(vec2 p){
  float v = 0.0; float a = 0.5;
  for(int i = 0; i < 5; i++){
    v += a * noise(p);
    p = p * 2.07 + 11.3;
    a *= 0.5;
  }
  return v;
}

float terrain(vec2 xz){
  float h = fbm(xz * 0.046 + vec2(uTime * 0.01, 0.0)) * 1.15;
  h += fbm(xz * 0.13 + 8.0) * 0.48;
  h += fbm(xz * 0.36) * 0.12;
  float farRidge = smoothstep(1.4, -18.0, xz.y);
  h += farRidge * (1.35 + fbm(xz * 0.034 + 3.0) * 1.55);
  float crest = exp(-pow((xz.y - 4.4) * 0.34, 2.0));
  h += crest * (1.15 + fbm(vec2(xz.x * 0.065, 1.4)) * 0.82);
  float nearRidge = smoothstep(3.2, 10.4, xz.y);
  h += nearRidge * (uNear + fbm(vec2(xz.x * 0.08, 2.2)) * 0.55);
  return h;
}

void main(){
  vec3 pos = position;
  vec2 xz = vec2(pos.x, pos.z);
  float h = terrain(xz);

  float d = distance(xz, uPointer);
  float ripple = sin(d * 2.35 - uTime * 7.6) * exp(-d * 0.14) * uWind;
  h += ripple * 0.62;

  for(int i = 0; i < 6; i++){
    vec4 ring = uRings[i];
    float age = uTime - ring.z;
    if(age > 0.0 && age < 2.4 && ring.w > 0.0){
      float rad = age * 10.5;
      float band = abs(distance(xz, ring.xy) - rad);
      h += exp(-band * band * 2.8) * ring.w * (1.0 - age / 2.4) * 1.15;
    }
  }

  vRidge = 0.0;
  if(uWormOn > 0.01){
    float travel = mix(-uSpan, uSpan, uWorm);
    float along = exp(-pow((pos.x - travel) * 0.22, 2.0));
    float across = exp(-pow((pos.z - uWormZ) * 0.55, 2.0));
    float wake = exp(-pow((pos.x - travel + 3.4) * 0.12, 2.0)) * exp(-pow((pos.z - uWormZ) * 0.28, 2.0));
    float head = exp(-pow((pos.x - travel) * 0.48, 2.0)) * exp(-pow((pos.z - uWormZ) * 0.8, 2.0));
    vRidge = (along * 1.2 + wake * 0.45 + head * 0.9) * across * uWormOn;
    h += (along * 1.05 + wake * 0.38 + head * 0.62) * across * uWormOn * uWormAmp;
    pos.x += sin(uTime * 38.0) * uShake * 0.045;
    pos.y += sin(uTime * 46.0) * uShake * 0.02;
  }

  float e = 0.55;
  float hx = terrain(xz + vec2(e, 0.0));
  float hz = terrain(xz + vec2(0.0, e));
  vNormal = normalize(vec3(h - hx, e, h - hz));

  pos.y += h;
  vHeight = h;
  vWorld = (modelMatrix * vec4(pos, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const SAND_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHeight;
varying float vRidge;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main(){
  vec3 n = normalize(vNormal);
  vec3 light = normalize(vec3(-0.42, 0.78, 0.38));
  vec3 rimDir = normalize(vec3(0.72, 0.18, -0.55));
  float diff = clamp(dot(n, light), 0.0, 1.0);
  float rim = pow(clamp(dot(n, rimDir), 0.0, 1.0), 1.6);
  vec3 shadow = vec3(0.722, 0.510, 0.290);
  vec3 sand = vec3(0.914, 0.784, 0.608);
  vec3 col = mix(shadow, sand, 0.18 + diff * 0.82);
  col += vec3(1.0, 0.82, 0.48) * rim * 0.38;
  col += vec3(1.0, 0.54, 0.12) * smoothstep(3.2, 6.4, vHeight) * 0.1;
  col = mix(col, vec3(0.28, 0.14, 0.05), clamp(vRidge, 0.0, 1.0) * 0.55);
  col = mix(col, vec3(1.0, 0.54, 0.12), clamp(vRidge, 0.0, 1.0) * 0.22);
  float grain = hash(gl_FragCoord.xy + uTime * 12.0) * 0.05;
  col += grain - 0.025;
  float haze = smoothstep(18.0, 48.0, length(vWorld.xz));
  col = mix(col, vec3(0.95, 0.74, 0.42), haze * 0.48);
  gl_FragColor = vec4(col, 1.0);
}
`;

const SPICE_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uPointer;
uniform float uBurst;
uniform float uWormX;
attribute float aSeed;
attribute float aScale;
varying float vAlpha;
varying float vGlow;

void main(){
  vec3 pos = position;
  float t = uTime * (0.16 + aSeed * 0.2);
  pos.y = 0.55 + mod(position.y + t * 0.85, 5.4);
  pos.x += sin(t * 1.5 + aSeed * 12.0) * 0.9;
  pos.z += cos(t * 1.2 + aSeed * 9.0) * 0.8;

  vec2 toPtr = uPointer - pos.xz;
  float dist = length(toPtr) + 0.001;
  float pull = smoothstep(16.0, 0.4, dist);
  pos.x += toPtr.x * pull * 0.78;
  pos.z += toPtr.y * pull * 0.78;
  pos.y += pull * 1.8;
  pos.x += sin(uTime * 3.2 + aSeed * 18.0) * pull * 1.35;
  pos.z += cos(uTime * 2.6 + aSeed * 14.0) * pull * 1.05;

  float nearWorm = exp(-pow((pos.x - uWormX) * 0.12, 2.0));
  float swirl = uBurst * nearWorm;
  pos.y += swirl * 5.2;
  pos.x += sin(uTime * 9.0 + aSeed * 20.0) * swirl * 2.8;
  pos.z += cos(uTime * 7.4 + aSeed * 11.0) * swirl * 1.6;

  vAlpha = 0.22 + pull * 0.7 + swirl * 0.55;
  vGlow = aScale;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float depth = max(-mv.z, 1.0);
  gl_PointSize = clamp((1.1 + aScale * 1.6 + pull * 1.8 + swirl * 2.2) * (64.0 / depth), 1.0, 5.4);
  gl_Position = projectionMatrix * mv;
}
`;

const SPICE_FRAG = /* glsl */ `
uniform vec3 uAmber;
uniform vec3 uGlow;
varying float vAlpha;
varying float vGlow;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  if(d > 0.5) discard;
  float core = smoothstep(0.5, 0.02, d);
  vec3 col = mix(uAmber, uGlow, core);
  gl_FragColor = vec4(col, core * vAlpha * 0.72);
}
`;

function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise2(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * ux + (c - a) * uy * (1 - ux) + (d - b) * ux * uy;
}

function fbm2(x: number, y: number) {
  let v = 0;
  let a = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < 5; i++) {
    v += a * noise2(px, py);
    px = px * 2.07 + 11.3;
    py = py * 2.07 + 11.3;
    a *= 0.5;
  }
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function wormLift(x: number, z: number, travel: number, wormZ: number, amp: number) {
  const alongDelta = (x - travel) * 0.22;
  const acrossDelta = (z - wormZ) * 0.55;
  const wakeX = (x - travel + 3.4) * 0.12;
  const wakeZ = (z - wormZ) * 0.28;
  const headX = (x - travel) * 0.48;
  const headZ = (z - wormZ) * 0.8;
  const along = Math.exp(-(alongDelta * alongDelta));
  const across = Math.exp(-(acrossDelta * acrossDelta));
  const wake = Math.exp(-(wakeX * wakeX)) * Math.exp(-(wakeZ * wakeZ));
  const head = Math.exp(-(headX * headX)) * Math.exp(-(headZ * headZ));
  return (along * 1.05 + wake * 0.38 + head * 0.62) * across * amp;
}

function terrainHeight(x: number, z: number, near: number) {
  let h = fbm2(x * 0.046, z * 0.046) * 1.15;
  h += fbm2(x * 0.13 + 8, z * 0.13 + 8) * 0.48;
  h += fbm2(x * 0.36, z * 0.36) * 0.12;
  const farRidge = smoothstep(1.4, -18, z);
  h += farRidge * (1.35 + fbm2(x * 0.034 + 3, z * 0.034 + 3) * 1.55);
  const crestDelta = (z - 4.4) * 0.34;
  const crest = Math.exp(-(crestDelta * crestDelta));
  h += crest * (1.15 + fbm2(x * 0.065, 1.4) * 0.82);
  const nearRidge = smoothstep(3.2, 10.4, z);
  h += nearRidge * (near + fbm2(x * 0.08, 2.2) * 0.55);
  return h;
}

function makeTitleTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const mark = document.querySelector("[data-wordmark]");
  const family = mark ? getComputedStyle(mark).fontFamily : "sans-serif";
  ctx.font = `700 248px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.letterSpacing = "22px";
  ctx.fillStyle = "#0E0B08";
  ctx.fillText("LUMISTRO", canvas.width / 2, canvas.height / 2 + 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSkyTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#F6E2B4");
  g.addColorStop(0.38, "#F0C57A");
  g.addColorStop(0.7, "#E8A84A");
  g.addColorStop(1, "#D4923E");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createDuneWorld(
  canvas: HTMLCanvasElement,
  onTapCount: (count: number) => void,
): Promise<DuneHandle> {
  await document.fonts.ready;
  THREE.ColorManagement.enabled = false;
  const reduced = prefersReducedMotion();
  const mobile = window.innerWidth < 768;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !mobile,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(capDpr());
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0xf0c57a, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf0c57a);

  const skyTex = makeSkyTexture();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(90, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  const camera = new THREE.PerspectiveCamera(mobile ? 58 : 46, window.innerWidth / window.innerHeight, 0.1, 140);
  const placeCamera = () => {
    if (window.innerWidth < 768) {
      camera.fov = 56;
      camera.position.set(0, 3.15, 12.8);
      camera.lookAt(0, 1.35, 0.8);
    } else {
      camera.fov = 46;
      camera.position.set(0, 3.35, 16.2);
      camera.lookAt(0, 1.42, 0.6);
    }
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  placeCamera();

  const segs = mobile ? 128 : 196;
  const sandGeo = new THREE.PlaneGeometry(78, 78, segs, segs);
  sandGeo.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -10, 0));
  const sandMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uWind: { value: 0 },
      uRings: { value: rings },
      uWorm: { value: 0 },
      uWormOn: { value: 0 },
      uShake: { value: 0 },
      uNear: { value: mobile ? 1.55 : 1.72 },
      uWormZ: { value: mobile ? 7.1 : 9.1 },
      uSpan: { value: mobile ? 3.5 : 7.4 },
      uWormAmp: { value: mobile ? 0.62 : 1 },
    },
    vertexShader: SAND_VERT,
    fragmentShader: SAND_FRAG,
    side: THREE.DoubleSide,
  });
  const sand = new THREE.Mesh(sandGeo, sandMat);
  scene.add(sand);

  const titleTex = makeTitleTexture();
  const title = new THREE.Mesh(
    new THREE.PlaneGeometry(mobile ? 6.4 : 14.6, mobile ? 1.6 : 3.65),
    new THREE.MeshBasicMaterial({ map: titleTex, transparent: true, depthWrite: false }),
  );
  title.position.set(0, mobile ? 1.64 : 1.58, mobile ? 0.15 : 0.35);
  scene.add(title);

  const count = mobile ? 20000 : 24000;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const scales = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 42;
    positions[i * 3 + 1] = Math.random() * 5.2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 28 - 2;
    seeds[i] = Math.random();
    scales[i] = Math.random();
  }
  const spiceGeo = new THREE.BufferGeometry();
  spiceGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  spiceGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  spiceGeo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
  const spiceMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uBurst: { value: 0 },
      uWormX: { value: -40 },
      uAmber: { value: new THREE.Color(0xff8a1f) },
      uGlow: { value: new THREE.Color(0xffd27a) },
    },
    vertexShader: SPICE_VERT,
    fragmentShader: SPICE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const spice = new THREE.Points(spiceGeo, spiceMat);
  scene.add(spice);

  const wormGroup = new THREE.Group();
  const wormMat = new THREE.MeshStandardMaterial({
    color: 0x24160e,
    roughness: 0.48,
    metalness: 0.12,
  });
  const wormSegs: THREE.Mesh[] = [];
  const wormGeo = new THREE.SphereGeometry(1, 18, 14);
  for (let i = 0; i < 11; i++) {
    const seg = new THREE.Mesh(wormGeo, wormMat);
    const scale = (mobile ? 0.58 : 0.92) - i * (mobile ? 0.022 : 0.034);
    seg.scale.set(scale * 1.25, scale * 0.92, scale);
    wormGroup.add(seg);
    wormSegs.push(seg);
  }
  const mouth = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 20),
    new THREE.MeshBasicMaterial({ color: 0x140c08 }),
  );
  mouth.rotation.y = Math.PI / 2;
  wormSegs[0].add(mouth);
  mouth.position.set(0.72, 0.05, 0);
  wormGroup.visible = false;
  scene.add(wormGroup);
  scene.add(new THREE.AmbientLight(0xf6efe3, 0.72));
  const sun = new THREE.DirectionalLight(0xffd27a, 1.55);
  sun.position.set(-8, 12, 6);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xff8a1f, 0.35);
  fill.position.set(6, 4, 8);
  scene.add(fill);

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const pointer = new THREE.Vector2(0, 0);
  let wind = 0;
  let tapCount = 0;
  let tapTimer = 0;
  let ringIndex = 0;
  let wormOn = 0;
  let wormT = 0;
  let burst = 0;
  let hidden = document.hidden;
  let raf = 0;
  const clock = new THREE.Clock();
  let running = true;

  const setPointer = (clientX: number, clientY: number) => {
    pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(ground, hit)) {
      pointer.set(hit.x, hit.z);
      wind = Math.min(1.7, wind + 0.24);
    }
  };

  const addRing = (x: number, z: number) => {
    rings[ringIndex].set(x, z, clock.getElapsedTime(), 1);
    ringIndex = (ringIndex + 1) % rings.length;
  };

  const summon = () => {
    wormOn = 1;
    wormT = 0;
    burst = 1;
    wormGroup.visible = true;
    tapCount = 0;
    onTapCount(3);
  };

  const onPointerMove = (e: PointerEvent) => setPointer(e.clientX, e.clientY);
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement | null)?.closest("button, a")) return;
    setPointer(e.clientX, e.clientY);
    addRing(pointer.x, pointer.y);
    tapCount += 1;
    tapTimer = 1.8;
    onTapCount(tapCount);
    if (tapCount >= 3) summon();
  };

  const onResize = () => {
    placeCamera();
    sandMat.uniforms.uNear.value = window.innerWidth < 768 ? 1.55 : 1.72;
    sandMat.uniforms.uWormZ.value = window.innerWidth < 768 ? 7.1 : 9.1;
    sandMat.uniforms.uSpan.value = window.innerWidth < 768 ? 3.5 : 7.4;
    sandMat.uniforms.uWormAmp.value = window.innerWidth < 768 ? 0.62 : 1;
    renderer.setPixelRatio(capDpr());
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  };

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("resize", onResize);
  const stopVis = watchVisibility((isHidden) => {
    hidden = isHidden;
    if (!isHidden && running) clock.getDelta();
  });

  const tick = () => {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    if (hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    wind *= 0.935;
    if (tapTimer > 0) {
      tapTimer -= dt;
      if (tapTimer <= 0 && wormOn === 0) {
        tapCount = 0;
        onTapCount(0);
      }
    }
    if (wormOn > 0) {
      wormT += dt * (reduced ? 1.1 : 0.28);
      const span = mobile ? 3.5 : 7.4;
      const wormZ = mobile ? 7.1 : 9.1;
      const travel = THREE.MathUtils.lerp(-span, span, Math.min(wormT, 1));
      wormGroup.visible = true;
      wormSegs.forEach((seg, i) => {
        const lag = i * 0.08;
        const x = travel - i * (mobile ? 0.48 : 0.82);
        const ground = terrainHeight(x, wormZ, sandMat.uniforms.uNear.value);
        const lift = wormLift(x, wormZ, travel, wormZ, sandMat.uniforms.uWormAmp.value);
        const breach = Math.sin(Math.min(wormT, 1) * Math.PI);
        const y = ground + lift * 0.64 - seg.scale.y * 0.06 + breach * 0.08 + Math.sin(t * 7.2 - lag * 8.0) * 0.04;
        const z = wormZ + Math.sin(t * 3.4 - lag * 5.0) * 0.08;
        seg.position.set(x, y, z);
        seg.rotation.z = Math.sin(t * 6.0 - i * 0.4) * 0.16;
      });
      spiceMat.uniforms.uWormX.value = travel;
      burst = Math.max(0.35, burst - dt * 0.18);
      if (wormT >= 1.15) {
        wormOn = 0;
        wormGroup.visible = false;
        onTapCount(0);
      }
    } else {
      burst *= 0.96;
    }

    sandMat.uniforms.uTime.value = reduced ? 0 : t;
    sandMat.uniforms.uPointer.value.copy(pointer);
    sandMat.uniforms.uWind.value = reduced ? 0 : wind;
    sandMat.uniforms.uWorm.value = Math.min(wormT, 1);
    sandMat.uniforms.uWormOn.value = wormOn;
    sandMat.uniforms.uShake.value = wormOn;
    spiceMat.uniforms.uTime.value = reduced ? 0.2 : t;
    spiceMat.uniforms.uPointer.value.copy(pointer);
    spiceMat.uniforms.uBurst.value = burst;

    if (!reduced) {
      const sway = Math.sin(t * 0.07) * 0.22 + (wormOn ? Math.sin(t * 42) * 0.1 : 0);
      camera.position.x = sway;
      camera.lookAt(0, window.innerWidth < 768 ? 1.35 : 1.42, window.innerWidth < 768 ? 0.8 : 0.6);
    }
    renderer.render(scene, camera);
  };
  tick();

  return {
    summon,
    dispose: () => {
      running = false;
      cancelAnimationFrame(raf);
      stopVis();
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      skyTex.dispose();
      sandGeo.dispose();
      sandMat.dispose();
      spiceGeo.dispose();
      spiceMat.dispose();
      title.geometry.dispose();
      (title.material as THREE.Material).dispose();
      titleTex.dispose();
      wormGeo.dispose();
      wormMat.dispose();
      mouth.geometry.dispose();
      (mouth.material as THREE.Material).dispose();
      renderer.dispose();
    },
  };
}
