import type * as THREE from "three";
import type { bus, Emitter, SceneEvents } from "../bus";
import type { DesertAudio } from "../audio";
import type { CameraDirector } from "./camera";
import type { Atmosphere } from "./atmosphere";
import type { GroundService } from "./ground";
import type { PostChain } from "./post";
import type { ScrollModel } from "./scroll";
import type { InputService } from "./input";
import type { TimeService } from "./time";
import type { QualityService } from "./quality";
import type { DomService } from "./dom";
import type { SandPool } from "./sandPool";

/* The contracts every system codes against. See CONTRACT.md for the prose version. */

/** The seven scroll zones, top to bottom. Every zone is a DOM element with `data-section="<name>"`. */
export type SectionName = "hero" | "swallow" | "experience" | "stormA" | "work" | "stormB" | "contact";
export const SECTIONS: readonly SectionName[] = ["hero", "swallow", "experience", "stormA", "work", "stormB", "contact"];

export type Tier = "low" | "medium" | "high" | "ultra";
export const TIERS: readonly Tier[] = ["low", "medium", "high", "ultra"];

/** What one quality tier may spend. Systems read it in init (ctx.quality.budget) and again in setQuality. */
export interface QualityBudget {
  readonly tier: Tier;
  /** 0 low, 1 medium, 2 high, 3 ultra: handy for `q.level >= 2` style gates. */
  readonly level: 0 | 1 | 2 | 3;
  /** Highest drawing-buffer pixels per CSS pixel. Below 1 renders under CSS resolution and lets the browser upscale. */
  readonly dprCap: number;
  /** The watchdog first scales resolution down to this fraction of dprCap, then drops a tier. */
  readonly minScale: number;
  /** MSAA samples on the HDR scene target. */
  readonly msaa: 0 | 2 | 4;
  /** Terrain grid resolution (n × n quads, sinh-spaced). */
  readonly terrainSegments: number;
  /** Terrain shading detail: 0 flat sand, 1 wind ripples, 2 ripples + sun glints + crest rim light. */
  readonly terrainDetail: 0 | 1 | 2;
  /** Capacity of the shared GPU sand pool (ctx.sand). */
  readonly sandCapacity: number;
  /** Ambient spice motes around the camera. */
  readonly spiceMotes: number;
  /** Multiplier for emission rates in new systems: 1 = desktop (high). Existing effects use exact per-tier tables. */
  readonly particleScale: number;
  /** Grains for the sand name and sand headings (#8, #16). */
  readonly maxSandGrains: number;
  /** GPGPU particle count for ping-pong simulations such as the spice eruption (#7). */
  readonly gpuParticles: number;
  /** Worm body tessellation: rings along the length × segments around. */
  readonly wormRings: number;
  readonly wormSegments: number;
  /** Ground height field: texels per side, and the world size it covers (units). */
  readonly groundFieldRes: number;
  readonly groundFieldSize: number;
  /** Ground glow (decal) field: texels per side. */
  readonly glowFieldRes: number;
  /** The real bloom pass ('bloom' slot): allowed at all, its resolution as a fraction of the frame, and its mip count. */
  readonly bloom: boolean;
  readonly bloomScale: number;
  readonly bloomLevels: number;
  /** Optional post passes declare a minimum postLevel; a pass runs only when q.postLevel >= its minimum. */
  readonly postLevel: 0 | 1 | 2 | 3;
  /** Heat shimmer and the sun-occlusion taps in the grade. */
  readonly shimmer: boolean;
  /** Whether later lanes may render shadow maps (monoliths, aircraft). */
  readonly shadows: boolean;
  /** Ground stamps accepted per frame (the rest are dropped). */
  readonly maxStampsPerFrame: number;
  /** Simultaneous synth voices for the score (#15). */
  readonly audioVoices: number;
}

/** One scroll zone, measured in document pixels. All progress values are clamped to 0..1. */
export interface SectionState {
  readonly name: SectionName;
  readonly el: HTMLElement | null;
  readonly top: number;
  readonly height: number;
  /** Viewport-centre progress: 0 when the zone's top edge crosses the middle of the viewport, 1 when its bottom edge does. */
  readonly progress: number;
  /** Sticky progress: 0 when the zone's top reaches the viewport top, 1 when its bottom reaches the viewport bottom. */
  readonly pinned: number;
  /** Enter-to-leave progress: 0 when the top enters at the viewport bottom, 1 when the bottom leaves at the top. */
  readonly through: number;
  /** Fraction of the viewport the zone covers. */
  readonly visible: number;
  /** The viewport centre is inside this zone. Exactly one zone is active. */
  readonly active: boolean;
}

export interface ScrollState {
  readonly y: number;
  readonly vh: number;
  readonly maxY: number;
  /** Whole-page progress 0..1. */
  readonly progress: number;
  /** Smoothed scroll speed in px/s (positive = down). */
  readonly velocity: number;
  readonly section: SectionName;
  readonly sectionProgress: number;
  readonly sections: Readonly<Record<SectionName, SectionState>>;
  /**
   * The original camera stage: 0 hero, 1 experience, 2 work, 3 contact, interpolated between the content sections'
   * `data-scene-stop` anchors and eased over time. Pinned to 0 under reduced motion.
   */
  readonly stage: number;
  readonly stageTarget: number;
}

export interface ClickInfo {
  readonly x: number;
  readonly y: number;
  readonly ndcX: number;
  readonly ndcY: number;
  /** ctx.time.realTime when it happened. */
  readonly time: number;
  readonly button: number;
  /** The pointer travelled past the drag threshold between down and up: treat as a drag, not a click. */
  readonly dragged: boolean;
  readonly touch: boolean;
  /** True when the click landed on the WebGL canvas (open sand), false when it landed on page content. */
  readonly onCanvas: boolean;
}

export interface InputState {
  /** Last pointer position in client pixels. */
  readonly x: number;
  readonly y: number;
  /** Pointer in normalised device coordinates, -1..1 with y up. */
  readonly ndc: THREE.Vector2;
  /** Pointer as -1..1 with y down: the camera parallax target before smoothing. */
  readonly parallax: THREE.Vector2;
  readonly inside: boolean;
  /** The last pointer event targeted the canvas, so open sand is under the pointer. */
  readonly overCanvas: boolean;
  readonly down: boolean;
  /** Down and moved past the drag threshold. */
  readonly dragging: boolean;
  readonly dragDistance: number;
  /** Pointer velocity in px/s (smoothed). */
  readonly velocity: THREE.Vector2;
  readonly speed: number;
  /** ctx.time.realTime of the last pointer move. */
  readonly lastMoveTime: number;
  /** The pointer moved since the previous frame. */
  readonly moved: boolean;
  /** Clicks since the previous frame, oldest first. Cleared every frame. */
  readonly clicks: readonly ClickInfo[];
  /** Space is held and focus is not in a text field. */
  readonly space: boolean;
  /** KeyboardEvent.code values currently held. */
  readonly keys: ReadonlySet<string>;
  /** The last pointer was a finger. */
  readonly touch: boolean;
  /** The device's primary pointer is coarse. */
  readonly coarse: boolean;
  /** Device tilt, -1..1 per axis (x right, y toward the user). Written by the tilt system; zero elsewhere. */
  readonly tilt: THREE.Vector2;
  /** Where the pointer ray meets the dunes (static dune height). Computed lazily once per frame. */
  readonly world: THREE.Vector3;
  readonly worldValid: boolean;
}

/** What every system receives each frame. One shared object: never keep a reference to it between frames. */
export interface Frame {
  /** Scaled, clamped frame time in seconds (simulation). */
  readonly dt: number;
  /** Unscaled, clamped frame time in seconds (UI smoothing). */
  readonly realDt: number;
  /** Scaled scene time in seconds: what shaders see as uTime. */
  readonly time: number;
  readonly realTime: number;
  readonly timeScale: number;
  readonly index: number;
  readonly scroll: ScrollState;
  readonly input: InputState;
  readonly quality: QualityBudget;
  readonly reduced: boolean;
}

/**
 * Cross-system APIs. Each providing system augments this interface from its own file:
 *   declare module "../core/types" { interface SystemApis { worm: WormApi } }
 * and calls ctx.api.provide("worm", api) in init. Consumers call ctx.api.get("worm") lazily and handle undefined.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SystemApis {}

export interface ApiRegistry {
  provide<K extends keyof SystemApis>(key: K, api: SystemApis[K]): void;
  get<K extends keyof SystemApis>(key: K): SystemApis[K] | undefined;
}

/** Uniforms that depend on the viewport, shared by every point-sprite material. */
export interface ViewUniforms {
  /** Pixels per world unit at distance 1: drawing-buffer height / (2 tan(fov / 2)). */
  uPxScale: { value: number };
  /** Drawing-buffer size in pixels. */
  uResolution: { value: THREE.Vector2 };
}

/** Project data handed to the scene by the server page (no content module is bundled into the scene). */
export interface ProjectInfo {
  slug: string;
  name: string;
  tagline: string;
  summary: string;
  year: string;
  kind: string;
  category: string;
  featured: boolean;
  stack: string[];
  outcomes: { value: string; label: string }[];
  image: { src: string; width: number; height: number; alt: string } | null;
  href: string;
  live: string | null;
  repo: string | null;
}

export interface SceneData {
  /** Featured projects first, in page order, then the rest. */
  projects: ProjectInfo[];
}

export interface Ctx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly canvas: HTMLCanvasElement;
  readonly camera: CameraDirector;
  readonly atmosphere: Atmosphere;
  readonly ground: GroundService;
  readonly post: PostChain;
  readonly events: Emitter<SceneEvents>;
  readonly bus: typeof bus;
  readonly scroll: ScrollModel;
  readonly input: InputService;
  readonly time: TimeService;
  readonly quality: QualityService;
  readonly dom: DomService;
  readonly sand: SandPool;
  readonly audio: DesertAudio;
  readonly view: ViewUniforms;
  readonly api: ApiRegistry;
  /** prefers-reduced-motion: the loop does not run; systems get a dt = 0 update at start, on resize and on requestFrame(). */
  readonly reduced: boolean;
  /** Under reduced motion, ask for one more static frame (coalesced). A no-op while the loop runs. */
  requestFrame(): void;
}

/**
 * A feature. The orchestrator calls init once (awaited if it returns a promise), then update every frame in
 * registration order, then lateUpdate after the camera is resolved. A throw from any method logs once and disables
 * only that system.
 */
export interface System {
  readonly name: string;
  init(ctx: Ctx): void | Promise<void>;
  update(f: Frame): void;
  /** After the CameraDirector has written the camera: billboards, screen projections, anything camera-relative. */
  lateUpdate?(f: Frame): void;
  /** Drawing-buffer size in pixels. */
  resize?(w: number, h: number): void;
  setQuality?(q: QualityBudget): void;
  dispose(): void;
}
