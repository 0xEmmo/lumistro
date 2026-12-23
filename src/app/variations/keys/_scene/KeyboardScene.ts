import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  allKeys,
  BOARD_D,
  BOARD_W,
  charToCode,
  codeToIds,
  keyById,
  PAD_D,
  PAD_W,
  type KeyDef,
} from "./layout";
import { capTop, caseGeometry, keycapGeometry, plateGeometry, disposeGeometryCache } from "./geometry";
import { buildAtlas, shadowTexture, type Atlas } from "./atlas";
import { Thock, type SoundKind } from "./audio";

export type LayoutMode = "wide" | "medium" | "small";

export type KeyboardSceneOptions = {
  container: HTMLElement;
  /** CSS font-family string for the legends (from next/font). */
  mono: string;
  reducedMotion: boolean;
  /** Called when a key on the model is clicked or tapped. */
  onKeyClick?: (key: KeyDef) => void;
  /** Called once the legends are printed and the first frame is on screen. */
  onReady?: () => void;
};

type KeyState = {
  def: KeyDef;
  mesh: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
  y: number;
  v: number;
  holds: number;
  glow: number;
  hover: number;
};

type Pose = {
  /** Lens shift in NDC, so the subject can sit off-centre without perspective distortion. */
  cx: number;
  cy: number;
  /** Camera distance from the target. */
  dist: number;
  elev: number;
  azim: number;
  yaw: number;
  tx: number;
};

type Angles = Pick<Pose, "elev" | "azim" | "yaw" | "tx">;
/** A screen region in NDC that the assembly is fitted into. */
type Region = { l: number; r: number; t: number; b: number };

type Queued = { at: number; run: () => void; seq?: boolean };

const PERSIMMON = new THREE.Color("#ff5a2c");
const TRAVEL = 0.15;
const RIM_Y = -0.13;
const PLATE_Y = -0.42;
const BOTTOM_Y = -1.0;
const BOARD_BEZEL = 0.5;
const PAD_BEZEL = 0.42;
const WELL = 0.08;
const PAD_X = BOARD_W / 2 + WELL + BOARD_BEZEL + 0.85 + PAD_W / 2 + WELL + PAD_BEZEL;
const PAD_Z = 0.45;
const FLOOR_Y = -1.75;
const ASSEMBLY_LEFT = -(BOARD_W / 2 + WELL + BOARD_BEZEL);
const ASSEMBLY_RIGHT = PAD_X + PAD_W / 2 + WELL + PAD_BEZEL;
const ASSEMBLY_CX = (ASSEMBLY_LEFT + ASSEMBLY_RIGHT) / 2;
const BOARD_OUTER_W = BOARD_W + 2 * (WELL + BOARD_BEZEL);

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

function soundKind(defs: KeyDef[]): SoundKind {
  if (defs.some((d) => d.kind === "macro")) return "macro";
  if (defs.some((d) => d.id === "Space")) return "space";
  if (defs.some((d) => d.kind === "mod" || d.kind === "accent")) return "mod";
  return "alpha";
}

function isInteractive(el: EventTarget | null) {
  return (
    el instanceof Element &&
    !!el.closest("a, button, input, textarea, select, label, summary, dialog, [role='button'], [role='dialog'], [contenteditable='true']")
  );
}

export class KeyboardScene {
  private opts: KeyboardSceneOptions;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.5, 250);
  private rig = new THREE.Group();
  private board = new THREE.Group();
  private pad = new THREE.Group();
  private floor = new THREE.Group();
  private keys = new Map<string, KeyState>();
  private meshes: THREE.Mesh[] = [];
  private disposables: { dispose: () => void }[] = [];
  private atlas: Atlas;
  private audio = new Thock();
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2(9, 9);
  private pointerDirty = false;
  private hovered: KeyState | null = null;
  private pointerKeys = new Map<number, { key: KeyState; x: number; y: number; t: number; touch: boolean }>();
  private tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  private scroll = 0;
  private heroInset = 0.5;
  /** Fraction of the stage height where the keyboard may end; below it only the shadow fades out. */
  private floorLine = 1;
  private mode: LayoutMode = "wide";
  private pose: Pose;
  private queue: Queued[] = [];
  private seqHeld = new Set<string>();
  private time = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private visible = true;
  private ready = false;
  private disposed = false;
  private width = 1;
  private height = 1;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private cursorSet = false;

  constructor(opts: KeyboardSceneOptions) {
    this.opts = opts;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse || window.innerWidth < 720 ? 1.5 : 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    opts.container.appendChild(canvas);

    // Studio light: a soft room for reflections, one key light with shadows, one cool rim.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.035).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.78;
    this.disposables.push(env, pmrem, room as unknown as { dispose: () => void });

    const key = new THREE.DirectionalLight(0xfff6ee, 2.5);
    key.position.set(-8, 15, 10);
    key.target.position.set(ASSEMBLY_CX, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -16;
    sc.right = 16;
    sc.top = 11;
    sc.bottom = -11;
    sc.near = 1;
    sc.far = 60;
    key.shadow.radius = 3.5;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.015;
    const rim = new THREE.DirectionalLight(0xdbe7ff, 1.15);
    rim.position.set(12, 7, -14);
    this.scene.add(key, key.target, rim);

    this.atlas = buildAtlas(allKeys, opts.mono, this.renderer.capabilities.getMaxAnisotropy());
    this.disposables.push(this.atlas);
    this.build();

    this.scene.add(this.rig, this.floor);
    this.rig.add(this.board, this.pad);
    this.board.rotation.x = 0.075;
    this.pad.position.set(PAD_X, 0, PAD_Z);
    this.pad.rotation.set(0.075, -0.1, 0);
    this.pose = this.fallbackPose();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(opts.container);
    this.io = new IntersectionObserver((entries) => {
      this.visible = entries.some((e) => e.isIntersecting);
      this.updateRunning();
    });
    this.io.observe(opts.container);
    this.resize();

    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    window.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);

    void this.printLegends();
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Build                                                                                    */
  /* ---------------------------------------------------------------------------------------- */

  private build() {
    const capBase = new THREE.MeshPhysicalMaterial({
      map: this.atlas.map,
      emissiveMap: this.atlas.glow,
      emissive: PERSIMMON,
      emissiveIntensity: 0,
      roughness: 0.52,
      metalness: 0,
      clearcoat: 0.18,
      clearcoatRoughness: 0.55,
      specularIntensity: 0.55,
      sheen: 0.25,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color("#ffffff"),
    });
    this.disposables.push(capBase);

    const caseMat = new THREE.MeshPhysicalMaterial({
      color: "#5d636d",
      metalness: 0.85,
      roughness: 0.33,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
    });
    const plateMat = new THREE.MeshStandardMaterial({ color: "#1b1e24", metalness: 0.55, roughness: 0.55 });
    const housingMat = new THREE.MeshStandardMaterial({ color: "#2a2e36", metalness: 0.1, roughness: 0.62 });
    this.disposables.push(caseMat, plateMat, housingMat);

    const addCase = (group: THREE.Group, halfW: number, halfD: number, bezel: number, outerR: number) => {
      const shell = new THREE.Mesh(
        caseGeometry({
          innerA: halfW + WELL,
          innerB: halfD + WELL,
          bezel,
          innerR: 0.1,
          outerR,
          rimY: RIM_Y,
          plateY: PLATE_Y,
          bottomY: BOTTOM_Y,
        }),
        caseMat,
      );
      shell.castShadow = true;
      shell.receiveShadow = true;
      const plate = new THREE.Mesh(plateGeometry(halfW + WELL + 0.01, halfD + WELL + 0.01, 0.1, PLATE_Y), plateMat);
      plate.receiveShadow = true;
      group.add(shell, plate);
      this.disposables.push(shell.geometry, plate.geometry);
    };
    addCase(this.board, BOARD_W / 2, BOARD_D / 2, BOARD_BEZEL, 0.42);
    addCase(this.pad, PAD_W / 2, PAD_D / 2, PAD_BEZEL, 0.36);

    // Switch housings, visible between the caps.
    const housingGeo = new THREE.BoxGeometry(0.62, 0.27, 0.62);
    this.disposables.push(housingGeo);
    const housings = new THREE.InstancedMesh(housingGeo, housingMat, allKeys.length);
    const padHousings = new THREE.InstancedMesh(housingGeo, housingMat, 4);
    housings.receiveShadow = padHousings.receiveShadow = true;
    const m = new THREE.Matrix4();
    let bi = 0;
    let pi = 0;

    for (const def of allKeys) {
      const macro = def.kind === "macro";
      const base = keycapGeometry(def.w, def.d, def.row, macro);
      const cell = this.atlas.cells.get(def.id)!;
      const srcUv = base.attributes.uv as THREE.BufferAttribute;
      const uv = new Float32Array(srcUv.count * 2);
      for (let i = 0; i < srcUv.count; i++) {
        uv[i * 2] = cell.u0 + srcUv.getX(i) * (cell.u1 - cell.u0);
        uv[i * 2 + 1] = cell.v0 + srcUv.getY(i) * (cell.v1 - cell.v0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setIndex(base.index);
      geo.setAttribute("position", base.attributes.position);
      geo.setAttribute("normal", base.attributes.normal);
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.boundingBox = base.boundingBox;
      geo.boundingSphere = base.boundingSphere;
      this.disposables.push(geo);

      const mat = capBase.clone();
      this.disposables.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const [W, D] = macro ? [PAD_W, PAD_D] : [BOARD_W, BOARD_D];
      const x = -W / 2 + def.x + def.w / 2;
      const z = -D / 2 + def.y + def.d / 2;
      mesh.position.set(x, 0, z);
      mesh.userData.id = def.id;
      (macro ? this.pad : this.board).add(mesh);
      this.meshes.push(mesh);
      this.keys.set(def.id, { def, mesh, mat, y: 0, v: 0, holds: 0, glow: 0, hover: 0 });

      m.makeTranslation(x, -0.27, z + capTop(def.w, def.d, def.row, macro).zc * 0.3);
      if (macro) padHousings.setMatrixAt(pi++, m);
      else housings.setMatrixAt(bi++, m);
    }
    housings.count = bi;
    padHousings.count = pi;
    this.board.add(housings);
    this.pad.add(padHousings);

    // Contact shadows on an imaginary floor.
    const mkShadow = (w: number, d: number, x: number, z: number, opacity: number) => {
      const tex = shadowTexture(w / d);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity });
      const geo = new THREE.PlaneGeometry(w, d);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, FLOOR_Y, z);
      mesh.renderOrder = -1;
      this.floor.add(mesh);
      this.disposables.push(tex, mat, geo);
      return mesh;
    };
    mkShadow(BOARD_OUTER_W + 4.5, BOARD_D + 2 * (WELL + BOARD_BEZEL) + 4.5, 0, 0.3, 0.38);
    const padShadow = mkShadow(PAD_W + 2 * (WELL + PAD_BEZEL) + 3.2, PAD_D + 2 * (WELL + PAD_BEZEL) + 3.2, PAD_X, PAD_Z + 0.3, 0.34);
    padShadow.rotation.y = -0.1;
    padShadow.userData.pad = true;
  }

  private async printLegends() {
    const fam = this.opts.mono;
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load(`400 40px ${fam}`),
          document.fonts.load(`500 40px ${fam}`),
          document.fonts.load(`600 40px ${fam}`),
        ]),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    } catch {
      // Legends fall back to the system monospace.
    }
    if (this.disposed) return;
    this.atlas.redraw();
    this.ready = true;
    this.render();
    this.updateRunning();
    this.opts.onReady?.();
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Public API                                                                               */
  /* ---------------------------------------------------------------------------------------- */

  /** Presses every key mapped to a KeyboardEvent.code. Returns false if none matched. */
  keyDown(code: string, volume = 1): boolean {
    const ids = codeToIds.get(code);
    if (!ids) return false;
    const defs: KeyDef[] = [];
    for (const id of ids) {
      const k = this.keys.get(id);
      if (!k) continue;
      if (k.holds === 0) defs.push(k.def);
      k.holds++;
    }
    if (defs.length) this.audio.down(soundKind(defs), volume);
    this.wake();
    return true;
  }

  keyUp(code: string, volume = 1) {
    const ids = codeToIds.get(code);
    if (!ids) return;
    const defs: KeyDef[] = [];
    for (const id of ids) {
      const k = this.keys.get(id);
      if (!k || k.holds === 0) continue;
      k.holds--;
      if (k.holds === 0) defs.push(k.def);
    }
    if (defs.length) this.audio.up(soundKind(defs), volume);
    this.wake();
  }

  releaseAll() {
    for (const k of this.keys.values()) k.holds = 0;
    this.seqHeld.clear();
    this.queue = [];
    this.wake();
  }

  /** Taps a key: down now, up after `hold` seconds. */
  tap(code: string, hold = 0.075, volume = 1) {
    this.keyDown(code, volume);
    this.queue.push({ at: this.time + hold, run: () => this.keyUp(code, volume) });
  }

  /** Types a word on the model, key by key, cancelling any word already being typed. */
  typeText(text: string, interval = 0.085, volume = 0.45) {
    for (const code of this.seqHeld) this.keyUp(code, 0);
    this.seqHeld.clear();
    this.queue = this.queue.filter((q) => !q.seq);
    let t = this.time + 0.02;
    for (const ch of text.slice(0, 24)) {
      const hit = charToCode(ch);
      if (!hit) continue;
      const at = t;
      const push = (q: Queued) => this.queue.push({ ...q, seq: true });
      if (hit.shift) {
        push({ at, run: () => this.seqDown("ShiftLeft", volume) });
        push({ at: at + interval * 0.85, run: () => this.seqUp("ShiftLeft", volume) });
      }
      push({ at: at + (hit.shift ? 0.02 : 0), run: () => this.seqDown(hit.code, volume) });
      push({ at: at + interval * 0.7, run: () => this.seqUp(hit.code, volume) });
      t += ch === " " ? interval * 1.6 : interval * (0.85 + ((ch.charCodeAt(0) * 37) % 10) / 30);
    }
    this.wake();
  }

  private seqDown(code: string, volume: number) {
    this.seqHeld.add(code);
    this.keyDown(code, volume);
  }

  private seqUp(code: string, volume: number) {
    if (!this.seqHeld.has(code)) return;
    this.seqHeld.delete(code);
    this.keyUp(code, volume);
  }

  /** 0 at the top of the page, 1 once the hero has scrolled away. */
  setScroll(p: number) {
    this.scroll = THREE.MathUtils.clamp(p, 0, 1);
    this.wake();
  }

  /** Fraction of the stage height, from the top, taken by the hero copy. */
  setHeroInset(f: number) {
    if (!Number.isFinite(f)) return;
    this.heroInset = THREE.MathUtils.clamp(f, 0, 0.8);
    this.frame();
    this.wake();
  }

  setSound(on: boolean) {
    this.audio.setEnabled(on);
  }

  /** Call from a user gesture so the audio context may start. */
  unlockAudio() {
    this.audio.unlock();
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.ro.disconnect();
    this.io.disconnect();
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.cursorSet) document.body.style.cursor = "";
    this.audio.dispose();
    for (const d of this.disposables) d.dispose();
    disposeGeometryCache();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Input                                                                                    */
  /* ---------------------------------------------------------------------------------------- */

  private onPointerMove = (e: PointerEvent) => {
    const r = this.opts.container.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pointerDirty = !isInteractive(e.target);
    if (!this.pointerDirty) this.setHover(null);
    if (e.pointerType === "mouse") {
      this.tilt.tx = THREE.MathUtils.clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      this.tilt.ty = THREE.MathUtils.clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
    }
    this.wake();
  };

  private pick(e: PointerEvent): KeyState | null {
    const r = this.opts.container.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    const hit = this.raycaster.intersectObjects(this.meshes, false)[0];
    if (!hit || !hit.object.visible || !hit.object.parent?.visible) return null;
    return this.keys.get(hit.object.userData.id as string) ?? null;
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.ready || e.button > 0 || isInteractive(e.target)) return;
    const key = this.pick(e);
    if (!key) return;
    const touch = e.pointerType === "touch";
    this.pointerKeys.set(e.pointerId, { key, x: e.clientX, y: e.clientY, t: performance.now(), touch });
    if (!touch) {
      this.audio.unlock();
      this.pressKey(key);
      this.opts.onKeyClick?.(key.def);
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const rec = this.pointerKeys.get(e.pointerId);
    if (!rec) return;
    this.pointerKeys.delete(e.pointerId);
    if (rec.touch) {
      const moved = Math.hypot(e.clientX - rec.x, e.clientY - rec.y);
      if (e.type === "pointerup" && moved < 12 && performance.now() - rec.t < 600) {
        this.audio.unlock();
        this.pressKey(rec.key);
        this.queue.push({ at: this.time + 0.09, run: () => this.releaseKey(rec.key) });
        this.opts.onKeyClick?.(rec.key.def);
      }
      return;
    }
    this.releaseKey(rec.key);
  };

  private pressKey(k: KeyState) {
    k.holds++;
    if (k.holds === 1) this.audio.down(soundKind([k.def]));
    this.wake();
  }

  private releaseKey(k: KeyState) {
    if (k.holds === 0) return;
    k.holds--;
    if (k.holds === 0) this.audio.up(soundKind([k.def]));
    this.wake();
  }

  private onBlur = () => this.releaseAll();

  private onVisibility = () => this.updateRunning();

  private setHover(k: KeyState | null) {
    if (this.hovered === k) return;
    this.hovered = k;
    const want = !!k;
    if (want !== this.cursorSet) {
      document.body.style.cursor = want ? "pointer" : "";
      this.cursorSet = want;
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Layout                                                                                   */
  /* ---------------------------------------------------------------------------------------- */

  private resize() {
    const r = this.opts.container.getBoundingClientRect();
    this.width = Math.max(1, Math.round(r.width));
    this.height = Math.max(1, Math.round(r.height));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    const vw = window.innerWidth;
    this.mode = vw >= 1100 ? "wide" : vw >= 720 ? "medium" : "small";
    // The stylesheet can make the stage taller than the space the keyboard owns (and fade it out),
    // so the soft shadow never ends on a hard edge where the stage stops.
    const floor = parseFloat(getComputedStyle(this.opts.container).getPropertyValue("--floor"));
    this.floorLine = Number.isFinite(floor) && floor > 0.3 ? Math.min(1, floor) : 1;
    this.pad.visible = this.mode !== "small";
    for (const m of this.floor.children) if (m.userData.pad) m.visible = this.pad.visible;
    this.frame();
    if (!this.ready) this.pose = this.targetPose();
    this.applyCamera();
    this.render();
  }

  private placeCamera(cam: THREE.PerspectiveCamera, p: Pose) {
    const target = new THREE.Vector3(p.tx, -0.3, 0);
    cam.position.set(
      target.x + p.dist * Math.sin(p.azim) * Math.cos(p.elev),
      target.y + p.dist * Math.sin(p.elev),
      target.z + p.dist * Math.cos(p.azim) * Math.cos(p.elev),
    );
    cam.lookAt(target);
    cam.near = Math.max(0.5, p.dist * 0.2);
    cam.far = p.dist * 3;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Corners of the visible hardware, in rig space before the rig's yaw. */
  private corners(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const box = (obj: THREE.Object3D, hw: number, hd: number) => {
      obj.updateMatrix();
      for (const x of [-hw, hw]) for (const z of [-hd, hd]) for (const y of [BOTTOM_Y, 0.5]) out.push(new THREE.Vector3(x, y, z).applyMatrix4(obj.matrix));
    };
    box(this.board, BOARD_W / 2 + WELL + BOARD_BEZEL, BOARD_D / 2 + WELL + BOARD_BEZEL);
    if (this.pad.visible) box(this.pad, PAD_W / 2 + WELL + PAD_BEZEL, PAD_D / 2 + WELL + PAD_BEZEL);
    return out;
  }

  private bounds(p: Pose, pts: THREE.Vector3[]) {
    const cam = this.camera.clone();
    cam.aspect = this.width / this.height;
    this.placeCamera(cam, p);
    const yaw = new THREE.Matrix4().makeRotationY(p.yaw);
    const b = { l: Infinity, r: -Infinity, t: -Infinity, b: Infinity };
    const v = new THREE.Vector3();
    for (const c of pts) {
      v.copy(c).applyMatrix4(yaw).project(cam);
      b.l = Math.min(b.l, v.x);
      b.r = Math.max(b.r, v.x);
      b.t = Math.max(b.t, v.y);
      b.b = Math.min(b.b, v.y);
    }
    return b;
  }

  /** Solves distance and lens shift so the hardware fills a screen region exactly. */
  private fit(a: Angles, region: Region): Pose {
    const pts = this.corners();
    const p: Pose = { ...a, dist: 40, cx: 0, cy: 0 };
    for (let i = 0; i < 4; i++) {
      const bb = this.bounds(p, pts);
      const s = Math.min((region.r - region.l) / (bb.r - bb.l), (region.t - region.b) / (bb.t - bb.b));
      p.dist /= s;
    }
    const bb = this.bounds(p, pts);
    p.cx = (region.l + region.r) / 2 - (bb.l + bb.r) / 2;
    p.cy = (region.t + region.b) / 2 - (bb.t + bb.b) / 2;
    return p;
  }

  private heroPose = this.fallbackPose();
  private asidePose = this.fallbackPose();

  private fallbackPose(): Pose {
    return { cx: 0, cy: 0, dist: 60, elev: 0.6, azim: 0, yaw: 0, tx: ASSEMBLY_CX };
  }

  /** Recomputes the framing for the current size, mode and hero copy height. */
  private frame() {
    const f = this.floorLine;
    // Vertical positions measured down from the top of the stage, as NDC, within the floor line.
    const down = (y: number) => 1 - (1 - y) * f;
    const aspect = this.width / (this.height * f);
    const top = 1 - 2 * Math.min(0.8, this.heroInset + 0.02);
    if (this.mode === "small") {
      this.heroPose = this.fit({ elev: 0.92, azim: 0.42, yaw: -0.34, tx: 0 }, { l: -1.22, r: 1.32, t: down(0.8), b: down(-0.98) });
      this.asidePose = this.heroPose;
      return;
    }
    if (this.mode === "medium") {
      this.heroPose =
        aspect >= 1.05
          ? this.fit({ elev: 0.55, azim: -0.34, yaw: 0.06, tx: ASSEMBLY_CX }, { l: -1.02, r: 0.96, t: top, b: down(-1.02) })
          : this.fit({ elev: 0.82, azim: 0.24, yaw: -0.46, tx: ASSEMBLY_CX }, { l: -1.08, r: 1.06, t: top - 0.04, b: down(-0.94) });
      this.asidePose = this.heroPose;
      return;
    }
    this.heroPose = this.fit({ elev: 0.53, azim: -0.36, yaw: 0.08, tx: ASSEMBLY_CX }, { l: -1.03, r: 0.97, t: top, b: -1.05 });
    const colRight = Math.min(0.2, (76 + this.width * 0.49) / this.width * 2 - 1 + 0.06);
    this.asidePose = this.fit({ elev: 0.95, azim: 0.3, yaw: -0.22, tx: ASSEMBLY_CX }, { l: colRight, r: 0.94, t: 0.6, b: -0.72 });
  }

  private targetPose(): Pose {
    if (this.mode !== "wide") return this.heroPose;
    const t = this.scroll * this.scroll * (3 - 2 * this.scroll);
    const out = { ...this.heroPose };
    for (const k of Object.keys(out) as (keyof Pose)[]) out[k] = this.heroPose[k] + (this.asidePose[k] - this.heroPose[k]) * t;
    return out;
  }

  private applyCamera() {
    this.placeCamera(this.camera, this.pose);
    const e = this.camera.projectionMatrix.elements;
    e[8] = -this.pose.cx;
    e[9] = -this.pose.cy;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Loop                                                                                     */
  /* ---------------------------------------------------------------------------------------- */

  private wake() {
    this.updateRunning();
  }

  private updateRunning() {
    const should = this.ready && this.visible && !document.hidden && !this.disposed;
    if (should && !this.running) {
      this.running = true;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    } else if (!should && this.running) {
      this.stop();
    }
  }

  private stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private loop = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.time += dt;
    this.step(dt);
    this.render();
  };

  private step(dt: number) {
    // Scheduled key events.
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= this.time);
      if (due.length) {
        this.queue = this.queue.filter((q) => q.at > this.time);
        due.sort((a, b) => a.at - b.at).forEach((q) => q.run());
      }
    }

    // Hover picking.
    if (this.pointerDirty && this.ready) {
      this.pointerDirty = false;
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const hit = this.raycaster.intersectObjects(this.meshes, false)[0];
      const k = hit && hit.object.parent?.visible ? (this.keys.get(hit.object.userData.id as string) ?? null) : null;
      this.setHover(k);
    }

    // Key springs and glow.
    const reduced = this.opts.reducedMotion;
    const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / sub;
    for (const k of this.keys.values()) {
      const down = k.holds > 0;
      const target = down ? -TRAVEL : 0;
      const stiff = down ? 2600 : reduced ? 1800 : 950;
      const zeta = down ? 0.9 : reduced ? 1 : 0.4;
      const c = 2 * Math.sqrt(stiff) * zeta;
      for (let i = 0; i < sub; i++) {
        const a = -stiff * (k.y - target) - c * k.v;
        k.v += a * h;
        k.y += k.v * h;
      }
      if (Math.abs(k.y - target) < 1e-4 && Math.abs(k.v) < 1e-3) {
        k.y = target;
        k.v = 0;
      }
      k.mesh.position.y = k.y;
      k.glow = down ? damp(k.glow, 1, 30, dt) : damp(k.glow, 0, 3.2, dt);
      k.hover = damp(k.hover, this.hovered === k ? 1 : 0, 14, dt);
      k.mat.emissiveIntensity = k.glow * 2.4 + k.hover * 0.55;
    }

    // Camera pose and the gentle tilt toward the pointer.
    const target = this.targetPose();
    const kPose = reduced ? 50 : 4.5;
    for (const key of Object.keys(target) as (keyof Pose)[]) this.pose[key] = damp(this.pose[key], target[key], kPose, dt);
    this.applyCamera();

    if (!reduced) {
      this.tilt.x = damp(this.tilt.x, this.tilt.tx, 3, dt);
      this.tilt.y = damp(this.tilt.y, this.tilt.ty, 3, dt);
    }
    const float = reduced ? 0 : Math.sin(this.time * 0.75) * 0.06;
    this.rig.rotation.set(this.tilt.y * 0.05, this.pose.yaw + this.tilt.x * 0.09, 0);
    this.rig.position.y = float;
    this.floor.rotation.y = this.rig.rotation.y;
    const fade = 1 - float * 1.5;
    for (const m of this.floor.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (m.userData.pad ? 0.34 : 0.38) * fade;
  }

  private render() {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }
}

export { keyById };
