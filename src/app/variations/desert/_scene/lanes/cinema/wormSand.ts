import * as THREE from "three";
import { NOISE_GLSL, SKY_GLSL, perFrame, smoothstep } from "../../common";
import type { AtmosphereUniforms } from "../../core/atmosphere";
import type { DetailedWorm } from "./detailedWorm";
import type { Ground } from "./path";
import { SPINE_N } from "./wormBody";

/*
 * Sand off the worm (#4): thin streams pouring from every exposed plate lip, two broad sheets off the flanks, and the
 * particle emitters (cascading grains, dust plumes where the body meets the sand, billows where the sand lands, and
 * the debris of a breach). The ribbons are rebuilt on the CPU each frame from the worm's spine; one shader draws them
 * as falling sand that stretches as it accelerates and tears into strands near the ground.
 */

/** What the shared sand pool offers (core/sandPool.ts emit()). */
export interface SandSink {
  emit(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, drag: number, alpha?: number): void;
}

const VERT = /* glsl */ `
attribute float aPour;
attribute vec3 aCoord;
attribute float aEdge;
varying float vPour;
varying vec3 vCoord;
varying vec3 vWorld;
varying float vEdge;
void main() {
  vPour = aPour;
  vCoord = aCoord;
  vEdge = aEdge;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uDust;
uniform float uFogScale;
uniform float uStream;
varying float vPour;
varying vec3 vCoord;
varying vec3 vWorld;
varying float vEdge;
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  if (vPour < 0.003) discard;
  // vCoord: x = distance along the body (or a stream's seed), y = 0 at the lip to 1 at the sand, z = drop height.
  float fallen = vCoord.y * vCoord.z;
  float tau = sqrt(max(fallen, 0.0));
  float x = vCoord.x;
  float n1 = vnoise(vec2(x * 0.9, tau * 1.1 - uTime * 2.3));
  float n2 = vnoise(vec2(x * 3.1 + 5.0, tau * 3.0 - uTime * 4.6));
  float n = n1 * 0.6 + n2 * 0.4;
  float tear = mix(0.2, 0.6, vCoord.y);
  float a;
  if (uStream > 0.5) {
    // A narrow stream: dense core, frayed edges, broken into clumps as it falls.
    float across = 1.0 - abs(vEdge * 2.0 - 1.0);
    float core = smoothstep(0.0, 0.7, across);
    float clump = vnoise(vec2(x * 3.1, tau * 2.6 - uTime * 5.2));
    a = core * smoothstep(tear - 0.15, tear + 0.35, clump * 0.7 + n * 0.3);
    a *= smoothstep(0.0, 0.04, vCoord.y) * (1.0 - smoothstep(0.62, 1.0, vCoord.y));
  } else {
    // Long strands that tear apart as they fall, never a solid curtain.
    a = smoothstep(tear + 0.22, tear + 0.45, n) * 0.75;
    a *= smoothstep(0.0, 0.05, vCoord.y) * (1.0 - smoothstep(0.45, 1.0, vCoord.y));
    a *= smoothstep(0.0, 0.25, vEdge) * smoothstep(1.0, 0.75, vEdge);
  }
  a *= vPour;
  if (a < 0.004) discard;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
  vec3 col = uDust * (0.3 + uSunCol * 0.075 + uSunCol * fwd * 0.45);
  col = mix(col, hazeFog(-V), clamp(fogFactor(dist) * uFogScale, 0.0, 1.0));
  gl_FragColor = vec4(col, a * 0.85);
}
`;

const STREAM_SEGS = 6;

export class WormSand {
  readonly group = new THREE.Group();
  /** Pour (0..1) and landing point of every spine sample's flank sheet, for dust where it lands. */
  readonly pour = new Float32Array(SPINE_N);
  readonly base = new Float32Array(SPINE_N * 3);
  private mat: THREE.ShaderMaterial;
  private streamMat: THREE.ShaderMaterial;
  private sheetGeo: THREE.BufferGeometry;
  private streamGeo: THREE.BufferGeometry;
  private sheets: THREE.Mesh;
  private streams: THREE.Mesh;
  private sPos: Float32Array;
  private sPour: Float32Array;
  private sCoord: Float32Array;
  private tPos!: Float32Array;
  private tPour!: Float32Array;
  private tCoord!: Float32Array;
  private streamCount = 0;
  private streamAngle!: Float32Array;
  private streamSeed!: Float32Array;
  private perLip = 3;
  private lips = 0;
  private T = new THREE.Vector3();
  private side = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private P = new THREE.Vector3();
  private N = new THREE.Vector3();
  private w = new THREE.Vector3();
  private g = new THREE.Vector3();

  constructor(atmosphere: AtmosphereUniforms, streamsPerLip: number) {
    const uniforms = { ...atmosphere, uDust: { value: new THREE.Color("#c99a66") }, uFogScale: { value: 1 }, uStream: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.streamMat = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uStream: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // Sheets: two ribbons (left and right flank), one column pair per spine sample.
    const n = SPINE_N;
    const verts = n * 2 * 2;
    this.sPos = new Float32Array(verts * 3);
    this.sPour = new Float32Array(verts);
    this.sCoord = new Float32Array(verts * 3);
    const sEdge = new Float32Array(verts);
    const index: number[] = [];
    for (let k = 0; k < 2; k++) {
      const off = k * n * 2;
      for (let i = 0; i < n; i++) {
        sEdge[off + i * 2] = i / (n - 1);
        sEdge[off + i * 2 + 1] = i / (n - 1);
      }
      for (let i = 0; i < n - 1; i++) {
        const a = off + i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.sheetGeo = new THREE.BufferGeometry();
    this.sheetGeo.setAttribute("position", new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.sheetGeo.setAttribute("aPour", new THREE.BufferAttribute(this.sPour, 1).setUsage(THREE.DynamicDrawUsage));
    this.sheetGeo.setAttribute("aCoord", new THREE.BufferAttribute(this.sCoord, 3).setUsage(THREE.DynamicDrawUsage));
    this.sheetGeo.setAttribute("aEdge", new THREE.BufferAttribute(sEdge, 1));
    this.sheetGeo.setIndex(index);
    this.sheets = new THREE.Mesh(this.sheetGeo, this.mat);
    this.sheets.frustumCulled = false;
    this.sheets.renderOrder = 4;
    this.streamGeo = new THREE.BufferGeometry();
    this.streams = new THREE.Mesh(this.streamGeo, this.streamMat);
    this.streams.frustumCulled = false;
    this.streams.renderOrder = 4;
    this.perLip = streamsPerLip;
    this.group.add(this.sheets, this.streams);
    this.group.visible = false;
  }

  setFogScale(v: number) {
    this.mat.uniforms.uFogScale.value = v;
    this.streamMat.uniforms.uFogScale.value = v;
  }

  /** (Re)build the stream ribbons for a plate count. */
  private buildStreams(lips: number) {
    this.lips = lips;
    const count = lips * this.perLip;
    this.streamCount = count;
    const verts = count * (STREAM_SEGS + 1) * 2;
    this.tPos = new Float32Array(verts * 3);
    this.tPour = new Float32Array(verts);
    this.tCoord = new Float32Array(verts * 3);
    const edge = new Float32Array(verts);
    this.streamAngle = new Float32Array(count);
    this.streamSeed = new Float32Array(count);
    const index: number[] = [];
    for (let s = 0; s < count; s++) {
      const h = ((s * 7919) % 1000) / 1000;
      this.streamAngle[s] = ((s % this.perLip) / this.perLip) * Math.PI * 2 + h * 1.7 + Math.floor(s / this.perLip) * 0.9;
      this.streamSeed[s] = h * 97;
      const first = s * (STREAM_SEGS + 1) * 2;
      for (let k = 0; k <= STREAM_SEGS; k++) {
        edge[first + k * 2] = 0;
        edge[first + k * 2 + 1] = 1;
      }
      for (let k = 0; k < STREAM_SEGS; k++) {
        const a = first + k * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aPour", new THREE.BufferAttribute(this.tPour, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aCoord", new THREE.BufferAttribute(this.tCoord, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aEdge", new THREE.BufferAttribute(edge, 1));
    geo.setIndex(index);
    const old = this.streamGeo;
    this.streamGeo = geo;
    this.streams.geometry = geo;
    old.dispose();
  }

  hide() {
    this.group.visible = false;
    this.pour.fill(0);
  }

  /** How hard sand pours from the body at spine sample i: hardest just after it leaves the dune, then a trickle. */
  pourAt(worm: DetailedWorm, i: number) {
    const path = worm.path;
    if (!path) return 0;
    const s = i / (SPINE_N - 1);
    const u = worm.headU - path.bodyLength * (1 - s);
    const since = (u - path.uEmerge) / path.speed;
    let p = u > path.uEmerge && u < path.uDive ? smoothstep(0, 0.3, since) * (0.07 + 0.93 * Math.exp(-since / 1.7)) : 0;
    p *= smoothstep(0.02, 0.16, s) * (1 - smoothstep(0.93, 0.99, s));
    return p;
  }

  /** Rebuild the sheets and streams. camRight: the camera's horizontal right vector; camPos for stream widths. */
  update(worm: DetailedWorm, ground: Ground, camRight: THREE.Vector3, camPos: THREE.Vector3) {
    const path = worm.path;
    if (!path || !worm.active) {
      this.hide();
      return;
    }
    this.group.visible = true;
    const n = SPINE_N;
    const sp = worm.spine;
    const L = path.bodyLength;
    const R = path.radius;
    const { T, side, up } = this;

    // Sheets off both flanks.
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1);
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, n - 1);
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
      const pour = this.pourAt(worm, i);
      for (let k = 0; k < 2; k++) {
        const sgn = k === 0 ? 1 : -1;
        const tx = cx + side.x * r * 0.72 * sgn;
        const ty = cy - r * 0.4;
        const tz = cz + side.z * r * 0.72 * sgn;
        const g = ground(tx, tz);
        const drop = Math.max(ty - g, 0);
        const spread = Math.min(drop * 0.14, r * 1.2);
        const bx = tx + side.x * spread * sgn;
        const bz = tz + side.z * spread * sgn;
        const by = Math.min(ground(bx, bz), ty);
        const p = drop > r * 0.25 ? pour : 0;
        const vi = (k * n + i) * 2;
        this.sPos[vi * 3] = tx;
        this.sPos[vi * 3 + 1] = ty;
        this.sPos[vi * 3 + 2] = tz;
        this.sPos[vi * 3 + 3] = bx;
        this.sPos[vi * 3 + 4] = by;
        this.sPos[vi * 3 + 5] = bz;
        this.sPour[vi] = p;
        this.sPour[vi + 1] = p;
        const along = s * L + k * 37;
        this.sCoord[vi * 3] = along;
        this.sCoord[vi * 3 + 1] = 0;
        this.sCoord[vi * 3 + 2] = drop;
        this.sCoord[vi * 3 + 3] = along;
        this.sCoord[vi * 3 + 4] = 1;
        this.sCoord[vi * 3 + 5] = drop;
        if (k === 0) {
          this.pour[i] = p;
          this.base[i * 3] = bx;
          this.base[i * 3 + 1] = by;
          this.base[i * 3 + 2] = bz;
        }
      }
    }
    this.sheetGeo.attributes.position.needsUpdate = true;
    this.sheetGeo.attributes.aPour.needsUpdate = true;
    this.sheetGeo.attributes.aCoord.needsUpdate = true;

    // Streams from every plate lip.
    const plates = worm.body.plates;
    if (plates !== this.lips) this.buildStreams(plates);
    const headS = worm.body.headS;
    const { P, N, w, g } = this;
    const width = R * 0.07;
    for (let st = 0; st < this.streamCount; st++) {
      const lip = Math.floor(st / this.perLip);
      const s = ((lip + 0.8) / plates) * headS;
      const i = Math.min(n - 1, Math.round(s * (n - 1)));
      const theta = this.streamAngle[st];
      worm.surfacePoint(i, theta, P, N);
      // Sand slides off the sides and the underside, not off the top.
      const fromTop = smoothstep(0.35, 0.8, N.y);
      const gy = ground(P.x, P.z);
      const drop = Math.max(P.y - gy, 0);
      let pour = this.pourAt(worm, i) * (1 - fromTop) * (drop > R * 0.3 ? 1 : 0);
      pour *= 0.55 + 0.45 * Math.sin(this.streamSeed[st] + worm.headU * 0.05);
      // Fall outward a little, then straight down.
      N.y = 0;
      const nl = N.length() || 1;
      N.multiplyScalar(1 / nl);
      const spread = Math.min(drop * 0.1, R * 0.7);
      const first = st * (STREAM_SEGS + 1) * 2;
      for (let k = 0; k <= STREAM_SEGS; k++) {
        const t = k / STREAM_SEGS;
        const out = Math.sqrt(t) * spread;
        g.set(P.x + N.x * out, P.y - drop * t, P.z + N.z * out);
        // Face the camera: widen across the view.
        w.subVectors(camPos, g);
        w.set(w.z, 0, -w.x);
        const wl = w.length() || 1;
        const half = width * (0.6 + 0.8 * t) * 0.5;
        w.multiplyScalar(half / wl);
        const v = (first + k * 2) * 3;
        this.tPos[v] = g.x - w.x;
        this.tPos[v + 1] = g.y;
        this.tPos[v + 2] = g.z - w.z;
        this.tPos[v + 3] = g.x + w.x;
        this.tPos[v + 4] = g.y;
        this.tPos[v + 5] = g.z + w.z;
        const c = first + k * 2;
        this.tPour[c] = pour;
        this.tPour[c + 1] = pour;
        this.tCoord[c * 3] = this.streamSeed[st];
        this.tCoord[c * 3 + 1] = t;
        this.tCoord[c * 3 + 2] = drop;
        this.tCoord[c * 3 + 3] = this.streamSeed[st];
        this.tCoord[c * 3 + 4] = t;
        this.tCoord[c * 3 + 5] = drop;
      }
    }
    this.streamGeo.attributes.position.needsUpdate = true;
    this.streamGeo.attributes.aPour.needsUpdate = true;
    this.streamGeo.attributes.aCoord.needsUpdate = true;
  }

  /**
   * Per-frame particles while the body is up: grains cascading off the surface, dust plumes where the body meets
   * the sand, and billows where the sheets land. `rate` scales every emission (quality × distance).
   */
  emit(worm: DetailedWorm, sink: SandSink, ground: Ground, time: number, dt: number, rate: number, far: boolean) {
    const path = worm.path;
    if (!path || dt <= 0) return;
    const R = path.radius;
    const n = SPINE_N;
    const P = this.P;
    const N = this.N;
    const scale = far ? 1.6 : R / 18;
    const rnd = Math.random;
    // Cascading grains, biased toward the front of the body, where sand pours off as it rises.
    for (let k = perFrame(1400 * rate, dt); k > 0; k--) {
      const s = 1 - Math.pow(rnd(), 1.8) * 0.85;
      const i = Math.min(n - 1, Math.floor(s * (n - 1)));
      if (worm.spine[i * 3 + 1] < worm.groundY[i] + worm.ringRadius[i] * 0.2) continue;
      worm.surfacePoint(i, rnd() * Math.PI * 2, P, N);
      if (N.y < -0.25) continue;
      const sp = 1.5 + rnd() * 3.5;
      const veil = rnd() < 0.25;
      const vk = veil ? 0.3 : 1;
      sink.emit(
        time - rnd() * dt,
        P.x + N.x * 0.4,
        P.y + N.y * 0.4,
        P.z + N.z * 0.4,
        N.x * sp * vk + (rnd() - 0.5) * 3,
        N.y * sp * (veil ? 0.2 : 1) + (rnd() - 0.3) * 2.5,
        N.z * sp * vk + (rnd() - 0.5) * 3,
        2.6 + rnd() * 2.2,
        (veil ? 2.4 + rnd() * 2.1 : 0.3 + rnd() * 0.45) * scale,
        veil ? 2 : 0,
        veil ? 0.5 : 0.22,
        veil ? 0.7 : 0.9,
      );
    }
    // Dust plumes where the body crosses the surface: churned sand boils up around it.
    for (let i = 1; i < n; i++) {
      const a = worm.spine[i * 3 - 2] - worm.groundY[i - 1];
      const b = worm.spine[i * 3 + 1] - worm.groundY[i];
      if (a <= 0 === b <= 0) continue;
      const cx = worm.spine[i * 3];
      const cz = worm.spine[i * 3 + 2];
      const cy = worm.groundY[i];
      const r = worm.ringRadius[i] * 1.25;
      for (let k = perFrame(28 * rate, dt); k > 0; k--) {
        const ang = rnd() * Math.PI * 2;
        const rr = r * (0.7 + rnd() * 0.6);
        const ox = Math.cos(ang);
        const oz = Math.sin(ang);
        const big = rnd() < 0.35;
        sink.emit(
          time - rnd() * dt,
          cx + ox * rr,
          cy + rnd() * 2,
          cz + oz * rr,
          ox * (2 + rnd() * 5),
          big ? 3 + rnd() * 6 : 1 + rnd() * 3,
          oz * (2 + rnd() * 5),
          4 + rnd() * 4,
          (big ? 8 + rnd() * 8 : 4 + rnd() * 4) * scale,
          1,
          0.55,
          0.6,
        );
      }
      for (let k = perFrame(90 * rate, dt); k > 0; k--) {
        const ang = rnd() * Math.PI * 2;
        const ox = Math.cos(ang);
        const oz = Math.sin(ang);
        const sp = 4 + rnd() * 9;
        sink.emit(time - rnd() * dt, cx + ox * r, cy + 0.5, cz + oz * r, ox * sp, 6 + rnd() * 12, oz * sp, 1.5 + rnd() * 1.5, (0.3 + rnd() * 0.5) * scale, 0, 0.25, 0.9);
      }
    }
    // Billows where the flank sheets land.
    for (let k = perFrame(30 * rate, dt); k > 0; k--) {
      const i = Math.floor(rnd() * n);
      const p = this.pour[i];
      if (p < 0.12 || rnd() > p) continue;
      sink.emit(
        time - rnd() * dt,
        this.base[i * 3] + (rnd() - 0.5) * R * 1.2,
        this.base[i * 3 + 1] + rnd() * 2,
        this.base[i * 3 + 2] + (rnd() - 0.5) * R * 1.2,
        (rnd() - 0.5) * 6,
        2 + rnd() * 5,
        (rnd() - 0.5) * 6,
        4 + rnd() * 3,
        (8 + rnd() * 8) * scale,
        1,
        0.5,
        0.8,
      );
    }
    void ground;
  }

  /** The breach itself: a fountain of grains, flying clods of sand and a wall of dust. */
  burst(sink: SandSink, at: THREE.Vector3, R: number, amount: number, scale: number, time: number, quality: number) {
    const rnd = Math.random;
    const big = scale > 1 ? 1.6 : 1;
    const n = Math.round(2600 * quality * amount);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * R * 1.3;
      const out = (3 + rnd() * 13) * big;
      sink.emit(time, at.x + Math.cos(a) * r, at.y + rnd() * 3, at.z + Math.sin(a) * r, Math.cos(a) * out, (18 + rnd() * 30) * (scale > 1 ? 1.7 : 1), Math.sin(a) * out, 3 + rnd() * 2.5, (0.3 + rnd() * 0.55) * scale, 0, 0.2);
    }
    // Flying debris: heavy clods thrown high and wide, trailing as they fall.
    const clods = Math.round(260 * quality * amount);
    for (let i = 0; i < clods; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * R;
      const out = (8 + rnd() * 22) * big;
      sink.emit(time + rnd() * 0.15, at.x + Math.cos(a) * r, at.y + rnd() * 4, at.z + Math.sin(a) * r, Math.cos(a) * out, (24 + rnd() * 34) * big, Math.sin(a) * out, 3.5 + rnd() * 2.5, (1.2 + rnd() * 1.6) * scale, 2, 0.12, 0.95);
    }
    const d = Math.round(130 * quality * amount);
    for (let i = 0; i < d; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * R * 1.7;
      sink.emit(time + rnd() * 0.5, at.x + Math.cos(a) * r, at.y + rnd() * 8, at.z + Math.sin(a) * r, Math.cos(a) * (2 + rnd() * 8), 3 + rnd() * 11, Math.sin(a) * (2 + rnd() * 8), 4.5 + rnd() * 3.5, (8 + rnd() * 9) * scale, 1, 0.55, 0.7);
    }
  }

  dispose() {
    this.sheetGeo.dispose();
    this.streamGeo.dispose();
    this.mat.dispose();
    this.streamMat.dispose();
  }
}
