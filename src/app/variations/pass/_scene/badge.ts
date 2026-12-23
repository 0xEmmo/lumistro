import * as THREE from "three";
import { PAPER } from "./palette";
import {
  type BadgeCopy,
  drawBack,
  drawFoilBands,
  drawFoilEmblem,
  drawFoilThickness,
  drawFront,
  drawSoftEdge,
  drawSoftShadow,
  drawStrap,
  ensureFonts,
  FACE_W,
  FOIL,
} from "./textures";

/*
 * A lanyard badge with its own small physics engine (no WebAssembly):
 * - the card is a rigid body integrated with XPBD (Müller et al. 2020), hanging from an
 *   elastic, damped tether attached above the card's slot;
 * - dragging pulls the grabbed point towards the pointer through a soft constraint, so the
 *   card swings around wherever it was held;
 * - a weak torsion spring settles the card on its nearest face, and unwinds full turns;
 * - the strap is a verlet rope pinned at both ends, drawn as a printed, twisting ribbon.
 */

const CARD_W = 1.6;
const CARD_H = 2.45;
const CARD_D = 0.034;
const CARD_R = 0.1;
const SLOT_W = 0.36;
const SLOT_H = 0.075;
const SLOT_Y = CARD_H / 2 - 0.13;
const ATTACH_Y = CARD_H / 2 + 0.27;
const STRAP_W = 0.34;

const GRAVITY = 30;
const SUBSTEPS = 12;
// Constraint springs, as stiffness (k) and damping ratio (ζ). XPBD takes compliance α = 1/k
// and a damping coefficient c = 2ζ√k (for a unit effective mass).
const TETHER_K = 12000;
const TETHER_ZETA = 0.38;
const DRAG_K = 2400;
const DRAG_ZETA = 0.75;
const TETHER_ALPHA = 1 / TETHER_K;
const TETHER_C = 2 * TETHER_ZETA * Math.sqrt(TETHER_K);
const DRAG_ALPHA = 1 / DRAG_K;
const DRAG_C = 2 * DRAG_ZETA * Math.sqrt(DRAG_K);
// Air drag: swings die away within a few periods; falling is barely slowed.
const LIN_DAMP = 1;
const FALL_DAMP = 0.35;
const ANG_DAMP = 1.2;
// The wall behind keeps the badge near its plane: a soft spring on depth.
const DEPTH_K = 12;
const DEPTH_C = 4;
const YAW_K = 14;
const YAW_DAMP = 1.5;
const MAX_SPEED = 16;
const MAX_SPIN = 28;
const ANCHOR_K = 70;
const ANCHOR_ZETA = 0.42;
const SHADOW_Z = -0.85;
const SHADOW_PAD = 0.3;

/** Face pixels per world unit. */
const PX = FACE_W / CARD_W;

const ROPE_SEGMENTS = 14;
const RIBBON_SAMPLES = 64;

export type BadgeFace = "front" | "back";

export type BadgeSceneOptions = {
  container: HTMLElement;
  handle: HTMLElement;
  family: string;
  copy: BadgeCopy;
  strapText: { name: string; role: string };
  reducedMotion: boolean;
  onFace?: (face: BadgeFace) => void;
  onReady?: () => void;
};

/**
 * The reflections: a dome that is bright above and dim, cobalt-tinted below, with two soft boxes.
 * Gentle enough that the glossy print stays readable, bright enough to read as gloss and metal.
 */
function makeStudio() {
  const studio = new THREE.Scene();
  const dome = new THREE.SphereGeometry(10, 48, 24);
  const position = dome.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(position.count * 3);
  const top = new THREE.Color(0.97, 0.96, 0.93);
  const horizon = new THREE.Color(0.53, 0.53, 0.53);
  const bottom = new THREE.Color(0.13, 0.14, 0.28);
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 10;
    if (y >= 0) c.lerpColors(horizon, top, Math.pow(y, 0.7));
    else c.lerpColors(horizon, bottom, Math.pow(-y, 0.8));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  dome.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  studio.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const box = (w: number, h: number, intensity: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity), side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
  };
  box(6, 3, 3, -4, 6, 5);
  box(1.2, 5, 2, 6, 1, 2);
  return studio;
}

function roundedRect(path: THREE.Path, cx: number, cy: number, w: number, h: number, r: number) {
  const x = cx - w / 2;
  const y = cy - h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x + w, y + h - r);
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  path.lineTo(x + r, y + h);
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x, y + r);
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

export class BadgeScene {
  static supported() {
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      // Release the probe context straight away; browsers cap how many can be live.
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      return Boolean(gl);
    } catch {
      return false;
    }
  }

  private readonly opts: BadgeSceneOptions;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly card = new THREE.Group();
  private readonly hitMeshes: THREE.Object3D[] = [];
  private readonly frontMat: THREE.MeshPhysicalMaterial;
  private readonly backMat: THREE.MeshPhysicalMaterial;
  private readonly strapFront: THREE.Mesh;
  private readonly shadowCard: THREE.Mesh;
  private readonly shadowStrap: THREE.Mesh;
  private readonly strapBack: THREE.Mesh;
  private readonly ribbon: THREE.BufferGeometry;
  private readonly shadowCardGeo = new THREE.BufferGeometry();
  private readonly shadowStrapGeo = new THREE.BufferGeometry();
  private readonly lightDir = new THREE.Vector3(3.2, -5.2, -9).normalize();
  private readonly shadowCorners = [
    new THREE.Vector3(-(CARD_W / 2 + SHADOW_PAD), -(CARD_H / 2 + SHADOW_PAD), 0),
    new THREE.Vector3(CARD_W / 2 + SHADOW_PAD, -(CARD_H / 2 + SHADOW_PAD), 0),
    new THREE.Vector3(CARD_W / 2 + SHADOW_PAD, CARD_H / 2 + SHADOW_PAD, 0),
    new THREE.Vector3(-(CARD_W / 2 + SHADOW_PAD), CARD_H / 2 + SHADOW_PAD, 0),
  ];
  private readonly textures: THREE.Texture[] = [];
  private readonly foilBands: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();
  private readonly mobile: boolean;

  // Rigid body state.
  private readonly pos = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly omega = new THREE.Vector3();
  private readonly invMass = 1;
  private readonly invInertia = new THREE.Vector3(
    12 / (CARD_H * CARD_H + CARD_D * CARD_D),
    12 / (CARD_W * CARD_W + CARD_D * CARD_D),
    12 / (CARD_W * CARD_W + CARD_H * CARD_H),
  );
  private readonly attachLocal = new THREE.Vector3(0, ATTACH_Y, 0);
  private readonly anchor = new THREE.Vector3();
  private readonly anchorPrev = new THREE.Vector3();
  private readonly anchorRest = new THREE.Vector3();
  private tether = 2;
  private dropping = false;
  private anchorVel = 0;
  private viewTopGap = 3;
  private introUntil = 0;
  private introActive = false;

  // Torsion: unwrapped yaw of the card face, and the face it is settling towards.
  private yawU = 0;
  private lastRawYaw = 0;
  private yawTarget = 0;
  private flipping = false;
  private face: BadgeFace = "front";

  // Dragging.
  private dragging = false;
  private pointerId = -1;
  private dragZ = 0;
  private readonly grabLocal = new THREE.Vector3();
  private readonly targetFrom = new THREE.Vector3();
  private readonly targetTo = new THREE.Vector3();
  private readonly targetNext = new THREE.Vector3();

  // Pointer tracking (for brushing past the badge).
  private pointerX = -1e4;
  private pointerY = -1e4;
  private pointerVX = 0;
  private pointerVY = 0;
  private pointerT = 0;
  private pointerFresh = false;
  private lastBrush = 0;
  private scrollY = 0;
  private scrollDelta = 0;

  // The strap.
  private readonly rope: THREE.Vector3[] = [];
  private readonly ropePrev: THREE.Vector3[] = [];
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly samples: THREE.Vector3[] = [];
  private readonly lengths = new Float32Array(RIBBON_SAMPLES + 1);
  private tileLength = 4;

  // Projected hull for the DOM handle.
  private readonly hull = [
    new THREE.Vector3(-CARD_W / 2, -CARD_H / 2, 0),
    new THREE.Vector3(CARD_W / 2, -CARD_H / 2, 0),
    new THREE.Vector3(CARD_W / 2, CARD_H / 2, 0),
    new THREE.Vector3(-CARD_W / 2, CARD_H / 2, 0),
    new THREE.Vector3(0, ATTACH_Y, 0),
  ];
  private handleBox = [0, 0, 0, 0];

  // Loop state.
  private width = 1;
  private height = 1;
  private viewH = 1;
  private raf = 0;
  private last = 0;
  private ready = false;
  private disposed = false;
  private inView = true;
  private pageVisible = true;
  private readonly resizeObserver: ResizeObserver;
  private readonly intersectionObserver: IntersectionObserver;

  // Scratch objects (no allocation in the loop).
  private readonly _r = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _c = new THREE.Vector3();
  private readonly _d = new THREE.Vector3();
  private readonly _n = new THREE.Vector3();
  private readonly _p = new THREE.Vector3();
  private readonly _t1 = new THREE.Vector3();
  private readonly _t2 = new THREE.Vector3();
  private readonly _t3 = new THREE.Vector3();
  private readonly _tg = new THREE.Vector3();
  private readonly _tgp = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();
  private readonly _tan = new THREE.Vector3();
  private readonly _nor = new THREE.Vector3();
  private readonly _hit = new THREE.Vector3();
  private readonly _ndc = new THREE.Vector2();
  private readonly _q = new THREE.Quaternion();
  private readonly _qi = new THREE.Quaternion();

  constructor(opts: BadgeSceneOptions) {
    this.opts = opts;
    this.mobile = window.matchMedia("(pointer: coarse)").matches || opts.container.clientWidth < 720;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // No tone mapping: the lights are balanced so the printed faces show their true colours.
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    const canvas = renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      display: "block",
    });
    opts.container.appendChild(canvas);
    this.renderer = renderer;

    this.pmrem = new THREE.PMREMGenerator(renderer);
    const studio = makeStudio();
    this.envTarget = this.pmrem.fromScene(studio, 0.02);
    studio.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
      }
    });
    const envMap = this.envTarget.texture;
    this.scene.environment = envMap;
    this.scene.environmentIntensity = 0.85;

    // Light: a soft sky, a cobalt bounce from below and one key light from the upper left.
    this.scene.add(new THREE.HemisphereLight(0xfffaf0, 0x5a68c8, 0.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(-3.2, 5.2, 9);
    this.scene.add(key);

    // The shadow on the poster behind: the card's outline projected along the key light, with a
    // soft-edged texture. Far cheaper than a shadow map and softer than one.
    const shadowTexture = new THREE.CanvasTexture(drawSoftShadow(CARD_W, CARD_H, SHADOW_PAD, CARD_R));
    this.textures.push(shadowTexture);
    this.shadowCardGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(12), 3));
    this.shadowCardGeo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    this.shadowCardGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const shadowCard = new THREE.Mesh(
      this.shadowCardGeo,
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        color: 0x050d66,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    shadowCard.frustumCulled = false;
    shadowCard.renderOrder = -1;
    shadowCard.visible = false;
    this.scene.add(shadowCard);
    this.shadowCard = shadowCard;

    // The card: an extruded body with a real slot punched through, and two printed faces.
    const shape = roundedRect(new THREE.Shape(), 0, 0, CARD_W, CARD_H, CARD_R) as THREE.Shape;
    shape.holes.push(roundedRect(new THREE.Path(), 0, SLOT_Y, SLOT_W, SLOT_H, SLOT_H / 2));
    const body = new THREE.ExtrudeGeometry(shape, { depth: CARD_D, bevelEnabled: false, curveSegments: 12 });
    body.translate(0, 0, -CARD_D / 2);
    const faceGeo = new THREE.ShapeGeometry(shape, 12);
    const uv = faceGeo.getAttribute("uv") as THREE.BufferAttribute;
    const position = faceGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (position.getX(i) + CARD_W / 2) / CARD_W, (position.getY(i) + CARD_H / 2) / CARD_H);
    }
    uv.needsUpdate = true;

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: PAPER,
      roughness: 0.42,
      clearcoat: 0.6,
      clearcoatRoughness: 0.22,
    });
    this.frontMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.4,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
    });
    this.backMat = this.frontMat.clone();

    const bodyMesh = new THREE.Mesh(body, bodyMat);
    const front = new THREE.Mesh(faceGeo, this.frontMat);
    front.position.z = CARD_D / 2 + 0.0008;
    const back = new THREE.Mesh(faceGeo, this.backMat);
    back.rotation.y = Math.PI;
    back.position.z = -CARD_D / 2 - 0.0008;

    // The holographic seal: rainbow bands that slide as the card tilts (see syncCard), under a
    // static embossed emblem.
    const foilBands = new THREE.CanvasTexture(drawFoilBands());
    foilBands.colorSpace = THREE.SRGBColorSpace;
    foilBands.wrapS = THREE.RepeatWrapping;
    foilBands.wrapT = THREE.RepeatWrapping;
    foilBands.center.set(0.5, 0.5);
    foilBands.rotation = 0.7;
    foilBands.repeat.set(1.5, 1.5);
    this.foilBands = foilBands;
    const foilEmblem = new THREE.CanvasTexture(drawFoilEmblem());
    foilEmblem.colorSpace = THREE.SRGBColorSpace;
    const foilThickness = new THREE.CanvasTexture(drawFoilThickness());
    this.textures.push(foilBands, foilEmblem, foilThickness);
    const foilX = FOIL.x / PX - CARD_W / 2;
    const foilY = CARD_H / 2 - FOIL.y / PX;
    const foil = new THREE.Mesh(
      new THREE.CircleGeometry(FOIL.r / PX, 64),
      new THREE.MeshPhysicalMaterial({
        map: foilBands,
        metalness: 0.45,
        roughness: 0.24,
        iridescence: 1,
        iridescenceIOR: 1.5,
        iridescenceThicknessMap: foilThickness,
        iridescenceThicknessMinimum: 220,
        iridescenceThicknessMaximum: 820,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        envMap,
        envMapIntensity: 1.1,
      }),
    );
    foil.position.set(foilX, foilY, CARD_D / 2 + 0.0016);
    const emblem = new THREE.Mesh(
      new THREE.CircleGeometry(FOIL.r / PX, 64),
      new THREE.MeshStandardMaterial({
        map: foilEmblem,
        transparent: true,
        metalness: 1,
        roughness: 0.28,
        envMap,
        envMapIntensity: 1.4,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    emblem.position.set(foilX, foilY, CARD_D / 2 + 0.0024);

    const metal = new THREE.MeshStandardMaterial({
      color: 0xc9ccd3,
      metalness: 1,
      roughness: 0.24,
      envMap,
      envMapIntensity: 1,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.013, 12, 40), metal);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(0, SLOT_Y + 0.064, 0);
    const clasp = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.13, 6, 16), metal);
    clasp.position.set(0, CARD_H / 2 + 0.11, 0);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.05), metal);
    trigger.position.set(0.045, CARD_H / 2 + 0.12, 0);
    const crimp = new THREE.Mesh(new THREE.BoxGeometry(STRAP_W * 1.04, 0.075, 0.032), metal);
    crimp.position.set(0, ATTACH_Y - 0.015, 0);

    const hitProxy = new THREE.Mesh(
      new THREE.PlaneGeometry(CARD_W + 0.24, CARD_H + 0.6),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    hitProxy.position.y = 0.18;
    hitProxy.visible = false;

    for (const mesh of [bodyMesh, front, back, foil, emblem, ring, clasp, trigger, crimp]) this.card.add(mesh);
    this.card.add(hitProxy);
    this.hitMeshes.push(hitProxy);
    this.card.visible = false;
    this.scene.add(this.card);

    // The strap ribbon (two meshes so the print reads correctly from both sides).
    for (let i = 0; i <= ROPE_SEGMENTS; i++) {
      this.rope.push(new THREE.Vector3());
      this.ropePrev.push(new THREE.Vector3());
    }
    this.curve = new THREE.CatmullRomCurve3(this.rope, false, "centripetal");
    for (let i = 0; i <= RIBBON_SAMPLES; i++) this.samples.push(new THREE.Vector3());
    this.ribbon = new THREE.BufferGeometry();
    const verts = (RIBBON_SAMPLES + 1) * 2;
    this.ribbon.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.ribbon.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.ribbon.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    const index: number[] = [];
    for (let i = 0; i < RIBBON_SAMPLES; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.ribbon.setIndex(index);
    this.strapFront = new THREE.Mesh(
      this.ribbon,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.FrontSide }),
    );
    this.strapBack = new THREE.Mesh(
      this.ribbon,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.BackSide }),
    );
    for (const strap of [this.strapFront, this.strapBack]) {
      strap.frustumCulled = false;
      strap.visible = false;
      this.scene.add(strap);
    }
    this.shadowStrapGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.shadowStrapGeo.setAttribute("uv", this.ribbon.getAttribute("uv"));
    this.shadowStrapGeo.setIndex(index);
    const softEdge = new THREE.CanvasTexture(drawSoftEdge());
    this.textures.push(softEdge);
    this.shadowStrap = new THREE.Mesh(
      this.shadowStrapGeo,
      new THREE.MeshBasicMaterial({
        color: 0x050d66,
        alphaMap: softEdge,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    this.shadowStrap.frustumCulled = false;
    this.shadowStrap.renderOrder = -1;
    this.shadowStrap.visible = false;
    this.scene.add(this.shadowStrap);

    // Events.
    opts.handle.addEventListener("pointerdown", this.onPointerDown);
    opts.handle.addEventListener("keydown", this.onKeyDown);
    opts.handle.addEventListener("blur", this.onBlur);
    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
    window.addEventListener("scroll", this.onScroll, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);
    this.scrollY = window.scrollY;
    this.pageVisible = !document.hidden;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(opts.container);
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        this.inView = entries[0]?.isIntersecting ?? true;
        this.updateRunning();
      },
      { rootMargin: "80px" },
    );
    this.intersectionObserver.observe(opts.container);
    this.resize();
    void this.loadPrint();
  }

  /** Turns the badge over to its other face. */
  flip() {
    if (!this.ready) return;
    const dir = this.face === "front" ? 1 : -1;
    this.yawTarget = Math.round(this.yawU / Math.PI) * Math.PI + Math.PI * dir;
    this.flipping = true;
    this.introActive = false;
    this.omega.y += 7 * dir;
  }

  /** A sideways push, as if flicked. Used by the keyboard controls. */
  nudge(direction: -1 | 1) {
    if (!this.ready) return;
    this._a.set(direction * 0.55, -0.7, 0).applyQuaternion(this.quat).add(this.pos);
    this.applyImpulse(this._b.set(direction * 1.6, 0.5, 0.25), this._a);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    const handle = this.opts.handle;
    handle.removeEventListener("pointerdown", this.onPointerDown);
    handle.removeEventListener("keydown", this.onKeyDown);
    handle.removeEventListener("blur", this.onBlur);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    window.removeEventListener("scroll", this.onScroll);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
      }
    });
    this.textures.forEach((t) => t.dispose());
    this.envTarget.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---------------------------------------------------------------------------------------

  private async loadPrint() {
    const { family, copy, strapText } = this.opts;
    await ensureFonts(family);
    if (this.disposed) return;
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const make = (canvas: HTMLCanvasElement) => {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = anisotropy;
      this.textures.push(texture);
      return texture;
    };
    const frontCanvas = document.createElement("canvas");
    drawFront(frontCanvas, family, copy);
    const backCanvas = document.createElement("canvas");
    drawBack(backCanvas, family, copy);
    this.frontMat.map = make(frontCanvas);
    this.backMat.map = make(backCanvas);
    this.frontMat.needsUpdate = true;
    this.backMat.needsUpdate = true;

    const strapCanvas = drawStrap(family, strapText.name, strapText.role);
    const strap = make(strapCanvas);
    strap.wrapS = THREE.RepeatWrapping;
    const strapMirror = strap.clone();
    strapMirror.repeat.set(-1, 1);
    strapMirror.needsUpdate = true;
    this.textures.push(strapMirror);
    (this.strapFront.material as THREE.MeshStandardMaterial).map = strap;
    (this.strapBack.material as THREE.MeshStandardMaterial).map = strapMirror;
    (this.strapFront.material as THREE.MeshStandardMaterial).needsUpdate = true;
    (this.strapBack.material as THREE.MeshStandardMaterial).needsUpdate = true;
    this.tileLength = (STRAP_W * strapCanvas.width) / strapCanvas.height;

    this.reset(!this.opts.reducedMotion);
    this.card.visible = true;
    this.strapFront.visible = true;
    this.strapBack.visible = true;
    this.shadowCard.visible = true;
    this.shadowStrap.visible = true;
    this.ready = true;
    this.opts.onReady?.();
    this.updateRunning();
  }

  private reset(intro: boolean) {
    this.quat.identity();
    this.prevQuat.identity();
    this.omega.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.yawU = 0;
    this.lastRawYaw = 0;
    this.yawTarget = 0;
    this.flipping = false;
    if (intro) {
      this.dropping = true;
      this.anchorVel = 0;
      this.anchor.copy(this.anchorRest);
      this.anchor.y += this.viewTopGap;
      this.pos.set(this.anchor.x, this.anchor.y - this.tether - ATTACH_Y, 0);
      this.vel.set(0.55, 0, 0.3);
      this.omega.set(0.2, 5.4, -0.3);
      this.introActive = true;
      this.introUntil = performance.now() + 3200;
    } else {
      this.dropping = false;
      this.anchor.copy(this.anchorRest);
      this.pos.set(this.anchor.x, this.anchor.y - this.tether - ATTACH_Y, 0);
      this.introActive = false;
    }
    this.prevPos.copy(this.pos);
    this.anchorPrev.copy(this.anchor);
    const attach = this._a.copy(this.attachLocal).add(this.pos);
    for (let i = 0; i <= ROPE_SEGMENTS; i++) {
      this.rope[i].lerpVectors(attach, this.anchor, i / ROPE_SEGMENTS);
      this.ropePrev[i].copy(this.rope[i]);
    }
    this.syncCard();
  }

  private resize() {
    const { container } = this.opts;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const portrait = this.camera.aspect < 0.8;
    const fromHeight = CARD_H / (portrait ? 0.42 : 0.5) / (2 * tanHalf);
    const fromWidth = CARD_W / (portrait ? 0.58 : 0.5) / (2 * tanHalf * this.camera.aspect);
    const distance = Math.max(fromHeight, fromWidth);
    this.camera.position.set(0, 0, distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.viewH = 2 * distance * tanHalf;

    const anchorY = this.viewH / 2 + 1.1;
    const centerY = portrait ? this.viewH * 0.13 : -this.viewH * 0.04;
    const shift = anchorY - this.anchorRest.y;
    this.anchorRest.set(0, anchorY, 0);
    this.tether = Math.max(0.6, anchorY - ATTACH_Y - centerY);
    // How far the anchor starts above its rest so that the whole card begins out of frame.
    this.viewTopGap = this.viewH / 2 - (centerY - CARD_H / 2) + 0.2;
    if (!this.dropping) {
      this.anchor.copy(this.anchorRest);
      this.anchorPrev.copy(this.anchorRest);
    } else {
      this.anchor.y += shift;
      this.anchorPrev.y += shift;
    }
    if (this.ready && !this.raf) {
      this.syncCard();
      this.updateRope(0);
      this.updateRibbon();
      this.updateShadows();
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateRunning() {
    const run = this.ready && this.inView && this.pageVisible && !this.disposed;
    if (run && !this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (dt === 0) return;

    if (this.introActive && now > this.introUntil) this.introActive = false;
    const reduced = this.opts.reducedMotion;

    if (this.dragging) {
      this.targetFrom.copy(this.targetTo);
      this.targetTo.copy(this.targetNext);
    } else if (!reduced) {
      // Idle air: a slow drift so the badge never looks pinned.
      const t = now / 1000;
      if (!this.introActive) {
        this.vel.x += (Math.sin(t * 0.63) * 0.7 + Math.sin(t * 1.71 + 1.3) * 0.3) * dt;
        this.omega.y += Math.sin(t * 0.83 + 0.4) * 0.3 * dt;
      }
      this.brush(now);
    }
    if (this.scrollDelta !== 0) {
      if (!reduced && !this.dragging) {
        const dy = THREE.MathUtils.clamp(this.scrollDelta, -160, 160);
        this.vel.y -= dy * 0.012;
        this.omega.z += dy * 0.0016;
      }
      this.scrollDelta = 0;
    }

    const h = dt / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s++) this.substep(h, s);

    this.syncCard();
    this.updateRope(dt);
    this.updateRibbon();
    this.updateShadows();
    this.syncHandle();
    this.renderer.render(this.scene, this.camera);
  };

  private toShadowPlane(v: THREE.Vector3) {
    const t = Math.max(0, (SHADOW_Z - v.z) / this.lightDir.z);
    return v.addScaledVector(this.lightDir, t);
  }

  private updateShadows() {
    const card = this.shadowCardGeo.getAttribute("position") as THREE.BufferAttribute;
    this.shadowCorners.forEach((corner, i) => {
      const v = this.toShadowPlane(this._t1.copy(corner).applyQuaternion(this.quat).add(this.pos));
      card.setXYZ(i, v.x, v.y, v.z);
    });
    card.needsUpdate = true;
    // The strap's shadow, widened about its centre line: the feathered edges eat into it.
    const src = this.ribbon.getAttribute("position") as THREE.BufferAttribute;
    const dst = this.shadowStrapGeo.getAttribute("position") as THREE.BufferAttribute;
    const mid = this._t2;
    for (let i = 0; i < src.count; i += 2) {
      mid.set((src.getX(i) + src.getX(i + 1)) / 2, (src.getY(i) + src.getY(i + 1)) / 2, (src.getZ(i) + src.getZ(i + 1)) / 2);
      for (let j = i; j < i + 2; j++) {
        this._t1.set(src.getX(j), src.getY(j), src.getZ(j)).sub(mid).multiplyScalar(1.7).add(mid);
        const v = this.toShadowPlane(this._t1);
        dst.setXYZ(j, v.x, v.y, v.z);
      }
    }
    dst.needsUpdate = true;
  }

  private substep(h: number, s: number) {
    // The drop-in: the anchor is lowered on a spring that never falls faster than gravity, so the
    // strap stays taut; it overshoots a little, and the card bounces with it.
    this.anchorPrev.copy(this.anchor);
    if (this.dropping) {
      const offset = this.anchor.y - this.anchorRest.y;
      let acc = -ANCHOR_K * offset - 2 * ANCHOR_ZETA * Math.sqrt(ANCHOR_K) * this.anchorVel;
      acc = Math.max(acc, -0.9 * GRAVITY);
      this.anchorVel += acc * h;
      this.anchor.y += this.anchorVel * h;
      if (Math.abs(offset) < 0.0015 && Math.abs(this.anchorVel) < 0.01) {
        this.dropping = false;
        this.anchor.copy(this.anchorRest);
        this.anchorVel = 0;
      }
    }

    this.vel.y -= GRAVITY * h;
    this.vel.z += (-DEPTH_K * this.pos.z - DEPTH_C * this.vel.z) * h;
    const drag = Math.exp(-LIN_DAMP * h);
    this.vel.set(this.vel.x * drag, this.vel.y * Math.exp(-FALL_DAMP * h), this.vel.z * drag);
    this.omega.multiplyScalar(Math.exp(-ANG_DAMP * h));
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.pos.addScaledVector(this.vel, h);
    this._q.set(this.omega.x, this.omega.y, this.omega.z, 0).multiply(this.quat);
    this.quat
      .set(
        this.quat.x + 0.5 * h * this._q.x,
        this.quat.y + 0.5 * h * this._q.y,
        this.quat.z + 0.5 * h * this._q.z,
        this.quat.w + 0.5 * h * this._q.w,
      )
      .normalize();

    this.solveTether(h);
    if (this.dragging) this.solveDrag(h, (s + 1) / SUBSTEPS, s / SUBSTEPS);

    this.vel.subVectors(this.pos, this.prevPos).divideScalar(h);
    this._q.copy(this.prevQuat).invert().premultiply(this.quat);
    const sign = this._q.w < 0 ? -1 : 1;
    this.omega.set(this._q.x, this._q.y, this._q.z).multiplyScalar((2 * sign) / h);

    this.updateYaw();
    const k = this.dragging ? YAW_K * 0.3 : YAW_K;
    this.omega.y += k * (this.yawTarget - this.yawU) * h;
    this.omega.y *= Math.exp(-YAW_DAMP * h);

    if (this.vel.lengthSq() > MAX_SPEED * MAX_SPEED) this.vel.setLength(MAX_SPEED);
    if (this.omega.lengthSq() > MAX_SPIN * MAX_SPIN) this.omega.setLength(MAX_SPIN);
  }

  /** v ← R · I⁻¹ · Rᵀ · v */
  private invInertiaWorld(v: THREE.Vector3) {
    this._qi.copy(this.quat).invert();
    v.applyQuaternion(this._qi);
    v.set(v.x * this.invInertia.x, v.y * this.invInertia.y, v.z * this.invInertia.z);
    return v.applyQuaternion(this.quat);
  }

  private generalizedInvMass(n: THREE.Vector3, r: THREE.Vector3) {
    const rn = this._t1.crossVectors(r, n);
    const irn = this.invInertiaWorld(this._t2.copy(rn));
    return this.invMass + rn.dot(irn);
  }

  private applyCorrection(p: THREE.Vector3, r: THREE.Vector3) {
    this.pos.addScaledVector(p, this.invMass);
    const dTheta = this.invInertiaWorld(this._t3.crossVectors(r, p));
    this._q.set(dTheta.x, dTheta.y, dTheta.z, 0).multiply(this.quat);
    this.quat
      .set(
        this.quat.x + 0.5 * this._q.x,
        this.quat.y + 0.5 * this._q.y,
        this.quat.z + 0.5 * this._q.z,
        this.quat.w + 0.5 * this._q.w,
      )
      .normalize();
  }

  private applyImpulse(impulse: THREE.Vector3, at: THREE.Vector3) {
    this.vel.addScaledVector(impulse, this.invMass);
    const r = this._r.subVectors(at, this.pos);
    this.omega.add(this.invInertiaWorld(this._t3.crossVectors(r, impulse)));
  }

  private solveTether(h: number) {
    const r = this._r.copy(this.attachLocal).applyQuaternion(this.quat);
    const a = this._a.copy(this.pos).add(r);
    const d = this._n.subVectors(a, this.anchor);
    const len = d.length();
    const C = len - this.tether;
    if (C <= 0 || len < 1e-9) return;
    const n = d.divideScalar(len);
    const w = this.generalizedInvMass(n, r);
    const alpha = TETHER_ALPHA / (h * h);
    const gamma = (TETHER_ALPHA * TETHER_C) / h;
    const prevA = this._b.copy(this.attachLocal).applyQuaternion(this.prevQuat).add(this.prevPos);
    const rel = this._c.subVectors(a, prevA).dot(n) - this._d.subVectors(this.anchor, this.anchorPrev).dot(n);
    const dLambda = (-C - gamma * rel) / ((1 + gamma) * w + alpha);
    this.applyCorrection(this._p.copy(n).multiplyScalar(dLambda), r);
  }

  private solveDrag(h: number, frac: number, prevFrac: number) {
    const target = this._tg.lerpVectors(this.targetFrom, this.targetTo, frac);
    const targetPrev = this._tgp.lerpVectors(this.targetFrom, this.targetTo, prevFrac);
    const r = this._r.copy(this.grabLocal).applyQuaternion(this.quat);
    const a = this._a.copy(this.pos).add(r);
    const d = this._n.subVectors(a, target);
    const C = d.length();
    if (C < 1e-7) return;
    const n = d.divideScalar(C);
    const w = this.generalizedInvMass(n, r);
    const alpha = DRAG_ALPHA / (h * h);
    const gamma = (DRAG_ALPHA * DRAG_C) / h;
    const prevA = this._b.copy(this.grabLocal).applyQuaternion(this.prevQuat).add(this.prevPos);
    const rel = this._c.subVectors(a, prevA).dot(n) - this._d.subVectors(target, targetPrev).dot(n);
    const dLambda = (-C - gamma * rel) / ((1 + gamma) * w + alpha);
    this.applyCorrection(this._p.copy(n).multiplyScalar(dLambda), r);
  }

  private updateYaw() {
    const f = this._t1.set(0, 0, 1).applyQuaternion(this.quat);
    const raw = Math.atan2(f.x, f.z);
    let delta = raw - this.lastRawYaw;
    if (delta > Math.PI) delta -= Math.PI * 2;
    else if (delta < -Math.PI) delta += Math.PI * 2;
    this.yawU += delta;
    this.lastRawYaw = raw;

    if (this.flipping) {
      if (Math.abs(this.yawTarget - this.yawU) < 0.12 && Math.abs(this.omega.y) < 1.2) this.flipping = false;
    } else {
      const period = this.introActive ? Math.PI * 2 : Math.PI;
      this.yawTarget = Math.round(this.yawU / period) * period;
      // A strap twisted by whole turns unwinds them, one turn at a time.
      if (
        !this.dragging &&
        Math.abs(this.yawTarget) > Math.PI * 1.5 &&
        Math.abs(this.yawTarget - this.yawU) < 0.15 &&
        Math.abs(this.omega.y) < 0.4
      ) {
        this.yawTarget -= Math.sign(this.yawTarget) * Math.PI * 2;
        this.flipping = true;
      }
    }

    const face: BadgeFace = Math.cos(this.yawU) >= 0 ? "front" : "back";
    if (face !== this.face) {
      this.face = face;
      this.opts.onFace?.(face);
    }
  }

  private syncCard() {
    this.card.position.copy(this.pos);
    this.card.quaternion.copy(this.quat);
    // Holographic shift: the seal's colour bands slide with the angle the card is seen at.
    const n = this._t1.set(0, 0, 1).applyQuaternion(this.quat);
    this.foilBands.offset.set(n.x * 1.4 + this.pos.x * 0.06, n.y * 1.2);
  }

  private updateRope(dt: number) {
    const N = ROPE_SEGMENTS;
    const pts = this.rope;
    const prev = this.ropePrev;
    const attach = this._a.copy(this.attachLocal).applyQuaternion(this.quat).add(this.pos);
    pts[0].copy(attach);
    pts[N].copy(this.anchor);
    const g = 16 * dt * dt;
    for (let i = 1; i < N; i++) {
      const p = pts[i];
      const q = prev[i];
      const vx = (p.x - q.x) * 0.94;
      const vy = (p.y - q.y) * 0.94;
      const vz = (p.z - q.z) * 0.94;
      q.copy(p);
      p.set(p.x + vx, p.y + vy - g, p.z + vz);
    }
    const span = attach.distanceTo(this.anchor);
    const seg = (Math.max(this.tether, span) * 1.012) / N;
    for (let k = 0; k < 20; k++) {
      for (let i = 0; i < N; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len <= seg || len < 1e-9) continue;
        const wa = i === 0 ? 0 : 1;
        const wb = i + 1 === N ? 0 : 1;
        if (wa + wb === 0) continue;
        const corr = (len - seg) / len / (wa + wb);
        a.set(a.x + dx * corr * wa, a.y + dy * corr * wa, a.z + dz * corr * wa);
        b.set(b.x - dx * corr * wb, b.y - dy * corr * wb, b.z - dz * corr * wb);
      }
    }
  }

  private updateRibbon() {
    const S = RIBBON_SAMPLES;
    for (let i = 0; i <= S; i++) this.curve.getPoint(i / S, this.samples[i]);
    let total = 0;
    this.lengths[0] = 0;
    for (let i = 1; i <= S; i++) {
      total += this.samples[i].distanceTo(this.samples[i - 1]);
      this.lengths[i] = total;
    }
    total = total || 1;
    const position = this.ribbon.getAttribute("position") as THREE.BufferAttribute;
    const normal = this.ribbon.getAttribute("normal") as THREE.BufferAttribute;
    const uv = this.ribbon.getAttribute("uv") as THREE.BufferAttribute;
    const hw = STRAP_W / 2;
    for (let i = 0; i <= S; i++) {
      const p = this.samples[i];
      const tan = this._tan.subVectors(this.samples[Math.min(S, i + 1)], this.samples[Math.max(0, i - 1)]);
      if (tan.lengthSq() < 1e-12) tan.set(0, 1, 0);
      tan.normalize();
      // Twist: aligned with the card at the clip, untwisted where the strap leaves the frame.
      const theta = this.yawU * (1 - this.lengths[i] / total);
      const side = this._side.set(Math.cos(theta), 0, -Math.sin(theta));
      side.addScaledVector(tan, -side.dot(tan));
      if (side.lengthSq() < 1e-8) side.set(0, 0, 1).cross(tan);
      side.normalize();
      const nor = this._nor.crossVectors(side, tan).normalize();
      const l = i * 2;
      position.setXYZ(l, p.x - side.x * hw, p.y - side.y * hw, p.z - side.z * hw);
      position.setXYZ(l + 1, p.x + side.x * hw, p.y + side.y * hw, p.z + side.z * hw);
      normal.setXYZ(l, nor.x, nor.y, nor.z);
      normal.setXYZ(l + 1, nor.x, nor.y, nor.z);
      const u = this.lengths[i] / this.tileLength;
      uv.setXY(l, u, 1);
      uv.setXY(l + 1, u, 0);
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    uv.needsUpdate = true;
  }

  private syncHandle() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const local of this.hull) {
      const v = this._t1.copy(local).applyQuaternion(this.quat).add(this.pos).project(this.camera);
      const x = ((v.x + 1) / 2) * this.width;
      const y = ((1 - v.y) / 2) * this.height;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = this.mobile ? 14 : 8;
    const box = [Math.round(minX - pad), Math.round(minY - pad), Math.round(maxX - minX + pad * 2), Math.round(maxY - minY + pad * 2)];
    const prev = this.handleBox;
    if (box[0] === prev[0] && box[1] === prev[1] && box[2] === prev[2] && box[3] === prev[3]) return;
    this.handleBox = box;
    const style = this.opts.handle.style;
    style.transform = `translate3d(${box[0]}px, ${box[1]}px, 0)`;
    style.width = `${Math.max(0, box[2])}px`;
    style.height = `${Math.max(0, box[3])}px`;
  }

  private toNdc(clientX: number, clientY: number) {
    const rect = this.opts.container.getBoundingClientRect();
    this._ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    return rect;
  }

  private raycast(clientX: number, clientY: number) {
    this.toNdc(clientX, clientY);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    this.card.updateMatrixWorld(true);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    return hits.length ? this._hit.copy(hits[0].point) : null;
  }

  private pointerToWorld(clientX: number, clientY: number, out: THREE.Vector3) {
    this.toNdc(clientX, clientY);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    const ray = this.raycaster.ray;
    const t = Math.abs(ray.direction.z) > 1e-6 ? (this.dragZ - ray.origin.z) / ray.direction.z : 0;
    out.copy(ray.direction).multiplyScalar(t).add(ray.origin);
    // The strap only reaches so far: pulling past it holds the card at full stretch.
    const reach = (this.tether + this._d.copy(this.grabLocal).sub(this.attachLocal).length()) * 0.995;
    const fromAnchor = this._c.subVectors(out, this.anchor);
    if (fromAnchor.length() > reach) out.copy(this.anchor).add(fromAnchor.setLength(reach));
    return out;
  }

  private brush(now: number) {
    if (!this.pointerFresh || now - this.lastBrush < 70) return;
    this.pointerFresh = false;
    const speed = Math.hypot(this.pointerVX, this.pointerVY);
    if (speed < 260) return;
    const hit = this.raycast(this.pointerX, this.pointerY);
    if (!hit) return;
    this.lastBrush = now;
    const worldPerPx = this.viewH / this.height;
    const impulse = this._b.set(this.pointerVX * worldPerPx, -this.pointerVY * worldPerPx, 0).multiplyScalar(0.03);
    if (impulse.length() > 0.35) impulse.setLength(0.35);
    this.applyImpulse(impulse, this._a.copy(hit));
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    if (!this.ready || event.button > 0) return;
    const hit = this.raycast(event.clientX, event.clientY);
    if (!hit) return;
    event.preventDefault();
    this.opts.handle.dataset.input = "pointer";
    this.opts.handle.focus({ preventScroll: true });
    try {
      this.opts.handle.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best-effort */
    }
    this.pointerId = event.pointerId;
    this.dragging = true;
    this.introActive = false;
    this.flipping = false;
    this.grabLocal.copy(hit).sub(this.pos).applyQuaternion(this._qi.copy(this.quat).invert());
    this.dragZ = hit.z;
    this.pointerToWorld(event.clientX, event.clientY, this.targetTo);
    this.targetFrom.copy(this.targetTo);
    this.targetNext.copy(this.targetTo);
    this.opts.handle.dataset.dragging = "true";
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    const now = event.timeStamp || performance.now();
    const dtp = Math.max(1, now - this.pointerT);
    if (this.pointerT > 0 && dtp < 200) {
      const k = 0.5;
      this.pointerVX = this.pointerVX * (1 - k) + ((event.clientX - this.pointerX) / dtp) * 1000 * k;
      this.pointerVY = this.pointerVY * (1 - k) + ((event.clientY - this.pointerY) / dtp) * 1000 * k;
    } else {
      this.pointerVX = 0;
      this.pointerVY = 0;
    }
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
    this.pointerT = now;
    this.pointerFresh = event.pointerType === "mouse" || event.pointerType === "pen";
    if (this.dragging && event.pointerId === this.pointerId) {
      this.pointerToWorld(event.clientX, event.clientY, this.targetNext);
    }
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    if (!this.dragging || event.pointerId !== this.pointerId) return;
    this.dragging = false;
    this.pointerId = -1;
    try {
      this.opts.handle.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
    this.opts.handle.dataset.dragging = "false";
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    this.opts.handle.dataset.input = "keyboard";
    if (!this.ready) return;
    switch (event.key) {
      case "ArrowLeft":
        this.nudge(-1);
        break;
      case "ArrowRight":
        this.nudge(1);
        break;
      case "ArrowUp":
        this.vel.y += 5;
        this.omega.x += 1.5;
        break;
      case "ArrowDown":
        this.vel.y -= 3;
        break;
      case "Enter":
      case " ":
      case "f":
      case "F":
        this.flip();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  private readonly onBlur = () => {
    delete this.opts.handle.dataset.input;
  };

  private readonly onScroll = () => {
    const y = window.scrollY;
    this.scrollDelta += y - this.scrollY;
    this.scrollY = y;
  };

  private readonly onVisibility = () => {
    this.pageVisible = !document.hidden;
    this.updateRunning();
  };
}
