import { TIERS, type QualityBudget, type Tier } from "./types";

/* Upgrade 18: quality tiers from device signals, a live FPS watchdog, and a budget every system reads. */

/**
 * The budget table. `high` reproduces the original desktop build exactly and `medium` the original mobile build
 * (coarse pointer or small screen), so those two tiers look exactly like the page did before tiers existed.
 */
export const BUDGETS: Record<Tier, QualityBudget> = {
  low: {
    tier: "low",
    level: 0,
    dprCap: 0.75,
    minScale: 0.7,
    msaa: 0,
    terrainSegments: 150,
    terrainDetail: 1,
    sandCapacity: 5000,
    spiceMotes: 500,
    particleScale: 0.3,
    maxSandGrains: 2500,
    gpuParticles: 16384,
    wormRings: 84,
    wormSegments: 22,
    groundFieldRes: 256,
    groundFieldSize: 384,
    glowFieldRes: 512,
    bloom: false,
    bloomScale: 0.25,
    bloomLevels: 3,
    postLevel: 0,
    shimmer: false,
    shadows: false,
    maxStampsPerFrame: 48,
    audioVoices: 6,
  },
  medium: {
    tier: "medium",
    level: 1,
    dprCap: 1.5,
    minScale: 0.55,
    msaa: 0,
    terrainSegments: 250,
    terrainDetail: 2,
    sandCapacity: 9000,
    spiceMotes: 900,
    particleScale: 0.42,
    maxSandGrains: 6000,
    gpuParticles: 65536,
    wormRings: 110,
    wormSegments: 28,
    groundFieldRes: 512,
    groundFieldSize: 512,
    glowFieldRes: 1024,
    bloom: true,
    bloomScale: 0.25,
    bloomLevels: 4,
    postLevel: 1,
    shimmer: true,
    shadows: false,
    maxStampsPerFrame: 96,
    audioVoices: 10,
  },
  high: {
    tier: "high",
    level: 2,
    dprCap: 2,
    minScale: 0.55,
    msaa: 4,
    terrainSegments: 420,
    terrainDetail: 2,
    sandCapacity: 22000,
    spiceMotes: 2200,
    particleScale: 1,
    maxSandGrains: 14000,
    gpuParticles: 147456,
    wormRings: 150,
    wormSegments: 40,
    groundFieldRes: 1024,
    groundFieldSize: 640,
    glowFieldRes: 1024,
    bloom: true,
    bloomScale: 0.5,
    bloomLevels: 5,
    postLevel: 2,
    shimmer: true,
    shadows: true,
    maxStampsPerFrame: 192,
    audioVoices: 16,
  },
  ultra: {
    tier: "ultra",
    level: 3,
    dprCap: 2,
    minScale: 0.6,
    msaa: 4,
    terrainSegments: 560,
    terrainDetail: 2,
    sandCapacity: 32000,
    spiceMotes: 3000,
    particleScale: 1.25,
    maxSandGrains: 24000,
    gpuParticles: 262144,
    wormRings: 180,
    wormSegments: 48,
    groundFieldRes: 1024,
    groundFieldSize: 768,
    glowFieldRes: 2048,
    bloom: true,
    bloomScale: 0.5,
    bloomLevels: 6,
    postLevel: 3,
    shimmer: true,
    shadows: true,
    maxStampsPerFrame: 256,
    audioVoices: 24,
  },
};

/**
 * Drawing-buffer pixel budget per tier, before the watchdog's renderScale. Only low is capped: it keeps software
 * renderers and weak devices on big screens fill-rate bound at a size they can draw smoothly (a phone at low
 * barely notices). Medium, high and ultra keep the original builds' resolution.
 */
export const MAX_PIXELS: Record<Tier, number> = {
  low: 160_000,
  medium: Infinity,
  high: Infinity,
  ultra: Infinity,
};

/** Pick a value per tier: `byTier(q, [low, medium, high, ultra])`. */
export function byTier<T>(q: QualityBudget, values: readonly [T, T, T, T]): T {
  return values[q.level];
}

export type DeviceSignals = {
  renderer: string;
  dpr: number;
  cores: number;
  memory: number | null;
  coarse: boolean;
  screenW: number;
  screenH: number;
  maxTexture: number;
  floatTargets: boolean;
};

export function readSignals(gl: WebGL2RenderingContext): DeviceSignals {
  let renderer = "";
  try {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    renderer = "";
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    renderer,
    dpr: window.devicePixelRatio || 1,
    cores: nav.hardwareConcurrency || 4,
    memory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    coarse: matchMedia("(pointer: coarse)").matches,
    screenW: window.screen?.width || window.innerWidth,
    screenH: window.screen?.height || window.innerHeight,
    maxTexture: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096,
    floatTargets: !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")),
  };
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|gdi generic/;
const MOBILE_WEAK = /mali-[4t]|mali-g(31|51|52|57|68|71)|adreno[^0-9]*[1-5]\d\d|adreno[^0-9]*6[0-3]\d|powervr|videocore|sgx/;
const MOBILE_STRONG = /adreno[^0-9]*(6[4-9]\d|7\d\d|8\d\d)|mali-g(7[2-9]|[6-9]10|615|715)|immortalis|xclipse/;
const DESKTOP_TOP = /apple m\d+ (pro|max|ultra)|apple m[3-9]|rtx [2-9]0[6-9]0|rtx [3-9]0\d0|rtx [4-9]\d{3}|rx [67]\d{3}|radeon pro w/;
const DESKTOP = /apple m\d|apple gpu|nvidia|geforce|quadro|rtx|gtx|radeon|amd|iris xe|intel.*arc/;
const INTEGRATED = /intel|mali|adreno/;

/** Initial tier and the highest tier the watchdog may step up to. */
export function detectTier(s: DeviceSignals): { tier: Tier; ceiling: Tier; why: string } {
  const r = s.renderer.toLowerCase();
  const phoneish = s.coarse && Math.min(s.screenW, s.screenH) < 900;
  if (SOFTWARE.test(r) || !s.floatTargets) return { tier: "low", ceiling: "low", why: "software renderer" };
  if (s.cores <= 2 || (s.memory !== null && s.memory <= 2)) return { tier: "low", ceiling: "medium", why: "few cores or little memory" };
  let tier: Tier;
  let ceiling: Tier;
  let why: string;
  if (MOBILE_WEAK.test(r)) [tier, ceiling, why] = ["low", "medium", "weak mobile GPU"];
  else if (MOBILE_STRONG.test(r)) [tier, ceiling, why] = ["medium", "high", "strong mobile GPU"];
  else if (DESKTOP_TOP.test(r)) [tier, ceiling, why] = [phoneish ? "medium" : "ultra", phoneish ? "high" : "ultra", "top desktop GPU"];
  else if (DESKTOP.test(r)) [tier, ceiling, why] = [phoneish ? "medium" : "high", phoneish ? "high" : "ultra", "desktop GPU"];
  else if (INTEGRATED.test(r)) [tier, ceiling, why] = ["medium", "high", "integrated GPU"];
  else [tier, ceiling, why] = phoneish ? ["medium", "high", "unknown mobile GPU"] : ["high", "ultra", "unknown GPU"];
  // Phones and small touch tablets run the mobile build, whatever the GPU.
  if (phoneish && TIERS.indexOf(tier) > 1) tier = "medium";
  if (s.cores <= 4 && s.memory !== null && s.memory <= 4 && TIERS.indexOf(tier) > 1) {
    tier = "medium";
    why += ", limited memory";
  }
  return { tier, ceiling, why };
}

type ChangeListener = (q: QualityBudget, prev: QualityBudget, reason: "detect" | "watchdog" | "override") => void;

const SLOW_MS = 30;
const FAST_MS = 17.6;
const WARMUP_S = 2.5;

export class QualityService {
  budget: QualityBudget;
  /** Dynamic resolution within the tier, 1 down to budget.minScale. */
  renderScale = 1;
  readonly signals: DeviceSignals;
  readonly detected: Tier;
  readonly ceiling: Tier;
  readonly locked: boolean;
  readonly reason: string;
  private debug: boolean;
  private ema = 16;
  private viewW = 0;
  private viewH = 0;
  private slowFor = 0;
  private fastFor = 0;
  private warm = 0;
  private dropped = false;
  private raised = false;
  private changeListeners = new Set<ChangeListener>();
  private scaleListeners = new Set<(scale: number) => void>();

  constructor(gl: WebGL2RenderingContext, opts: { search: URLSearchParams | null; reduced: boolean }) {
    this.signals = readSignals(gl);
    const det = detectTier(this.signals);
    this.detected = det.tier;
    this.ceiling = det.ceiling;
    const q = opts.search?.get("q");
    const forced = q && (TIERS as readonly string[]).includes(q) ? (q as Tier) : null;
    this.locked = !!forced || !!opts.search?.has("hq") || opts.reduced;
    this.debug = opts.search?.get("debug") === "quality";
    const tier = forced ?? det.tier;
    this.reason = forced ? "url override" : det.why;
    this.budget = BUDGETS[tier];
    this.log(`start ${tier} (${this.reason}; renderer "${this.signals.renderer}")`);
  }

  get tier(): Tier {
    return this.budget.tier;
  }

  /**
   * Drawing-buffer pixels per CSS pixel right now: the device ratio capped by the tier's dprCap and pixel budget
   * (MAX_PIXELS, for the viewport given to setViewport), times the watchdog's renderScale.
   */
  get pixelRatio() {
    let pr = Math.min(this.signals.dpr, this.budget.dprCap);
    const area = this.viewW * this.viewH;
    const cap = MAX_PIXELS[this.budget.tier];
    if (area > 0 && area * pr * pr > cap) pr = Math.sqrt(cap / area);
    return pr * this.renderScale;
  }

  /** The canvas size in CSS pixels, so pixelRatio can respect the tier's pixel budget. DesertScene calls this. */
  setViewport(cssW: number, cssH: number) {
    this.viewW = Math.max(0, cssW);
    this.viewH = Math.max(0, cssH);
  }

  onChange(fn: ChangeListener) {
    this.changeListeners.add(fn);
    return () => {
      this.changeListeners.delete(fn);
    };
  }

  /** Called when only the dynamic resolution changed (resize the canvas, nothing else). */
  onScale(fn: (scale: number) => void) {
    this.scaleListeners.add(fn);
    return () => {
      this.scaleListeners.delete(fn);
    };
  }

  /** Force a tier (for tests and debugging). */
  set(tier: Tier, reason: "detect" | "watchdog" | "override" = "override") {
    if (tier === this.budget.tier) return;
    const prev = this.budget;
    this.budget = BUDGETS[tier];
    this.renderScale = 1;
    this.resetWatch();
    this.log(`${prev.tier} -> ${tier} (${reason})`);
    for (const l of Array.from(this.changeListeners)) l(this.budget, prev, reason);
  }

  /** Restart the warm-up, e.g. after the tab was hidden. */
  resetWatch() {
    this.warm = 0;
    this.ema = 16;
    this.slowFor = 0;
    this.fastFor = 0;
  }

  /**
   * Feed one raw frame interval (ms, unclamped). Steps down after sustained frames slower than 30 ms (resolution
   * first, then the tier), with a settle period after every change. Steps up once, at most, after a long run at
   * the display's full rate with no step-down ever.
   */
  sample(frameMs: number) {
    if (this.locked) return;
    const ms = Math.min(Math.max(frameMs, 0), 100);
    const dt = ms / 1000;
    if (this.warm < WARMUP_S) {
      this.warm += dt;
      return;
    }
    this.ema = this.ema * 0.95 + ms * 0.05;
    if (this.ema > SLOW_MS) this.slowFor += dt;
    else this.slowFor = Math.max(0, this.slowFor - dt);
    if (this.slowFor > 1.5) {
      this.slowFor = 0;
      this.stepDown();
      return;
    }
    const canRaise = !this.dropped && !this.raised && this.renderScale > 0.999 && TIERS.indexOf(this.tier) < TIERS.indexOf(this.ceiling);
    this.fastFor = canRaise && this.ema < FAST_MS ? this.fastFor + dt : 0;
    if (this.fastFor > 10) {
      this.raised = true;
      this.set(TIERS[TIERS.indexOf(this.tier) + 1], "watchdog");
    }
  }

  private stepDown() {
    this.dropped = true;
    const min = this.budget.minScale;
    if (this.renderScale > min + 0.001) {
      this.renderScale = Math.max(min, this.renderScale * 0.85);
      this.warm = WARMUP_S - 1;
      this.ema = 16;
      this.log(`resolution scale ${this.renderScale.toFixed(2)}`);
      for (const l of Array.from(this.scaleListeners)) l(this.renderScale);
      return;
    }
    const i = TIERS.indexOf(this.tier);
    if (i > 0) this.set(TIERS[i - 1], "watchdog");
  }

  private log(msg: string) {
    if (this.debug) console.info(`[quality] ${msg}`);
  }
}
