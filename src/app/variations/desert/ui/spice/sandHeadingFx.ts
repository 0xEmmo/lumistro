import { bus } from "../../_scene/bus";
import type { Tier } from "../../_scene/core/types";
import { fontsReady, measureGlyphs, prng, rasterizeGlyphs, sampleGrains } from "../../_scene/lanes/spice/glyphs";

/*
 * #16 Sand-blasted headings. A heading forms out of sand blown in from upwind as it scrolls into view (the crisp DOM
 * text fades in on top of the settled grains), and blasts away downwind when it is scrolled past, drifting back if
 * you scroll up again. The DOM text is the truth: it is only ever masked, never replaced, and the grains live in one
 * shared fixed 2D canvas per page that draws only while something moves.
 *
 * Each grain is a pure function of two clocks: `form` (0 = still upwind, FORM_T = landed and covered by the text)
 * and `blow` (0 = attached, BLOW_T = gone), so any interruption (a fast scroll, a reversal) stays continuous.
 */

const FORM_SPREAD = 0.6; // s for the gust front to cross the text
const FORM_JITTER = 0.2;
const FLY = 0.55;
const FLY_JITTER = 0.35;
const REVEAL = 1.05; // the crisp text front trails the landing grains by this much
const FORM_T = REVEAL + FORM_SPREAD * 1.1 + 0.1;
const BLOW_SPREAD = 0.5;
const BLOW_JITTER = 0.12;
const BLOW_T = 2.3;
const SOFT = 0.08; // mask edge, in text widths
const DISSOLVE_T = 0.85;
const UNBLOW_SPEED = 1.6;

const GRAIN_CAP: Record<Tier, number> = { low: 0, medium: 1500, high: 2400, ultra: 3400 };
/** Grain colours after the heading's own: haze, sand, a few sparks of spice. */
const TONES: [number, number, number][] = [
  [227, 201, 160],
  [212, 154, 95],
  [255, 138, 42],
];
const LEVELS = 4;

const DRAW = 1;
const AGAIN = 2;

const smooth = (a: number, b: number, x: number) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

function parseColor(c: string): [number, number, number] {
  const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  return m ? [+m[1], +m[2], +m[3]] : [243, 231, 211];
}

/* ------------------------------------------------------------ the overlay */

const overlays = new Map<HTMLElement, Overlay>();

class Overlay {
  readonly canvas = document.createElement("canvas");
  readonly g: CanvasRenderingContext2D | null;
  readonly items = new Set<SandHeadingFx>();
  w = 0;
  h = 0;
  dpr = 1;
  private raf = 0;
  private drew = false;
  private shown = false;

  constructor(readonly root: HTMLElement) {
    const c = this.canvas;
    c.setAttribute("aria-hidden", "true");
    c.setAttribute("data-sand-overlay", "");
    c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;visibility:hidden";
    root.appendChild(c);
    this.g = c.getContext("2d");
    window.addEventListener("scroll", this.wake, { passive: true });
    window.addEventListener("resize", this.onResize);
  }

  wake = () => {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  };

  private onResize = () => {
    for (const fx of this.items) fx.invalidate();
    this.wake();
  };

  private fit() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.drew = false;
  }

  private tick = (now: number) => {
    this.raf = 0;
    this.fit();
    const g = this.g;
    if (this.drew && g) g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drew = false;
    let again = false;
    const t = now / 1000;
    for (const fx of this.items) {
      const r = fx.frame(t, g, this);
      if (r & DRAW) this.drew = true;
      if (r & AGAIN) again = true;
    }
    if (this.drew !== this.shown) {
      this.shown = this.drew;
      this.canvas.style.visibility = this.drew ? "visible" : "hidden";
    }
    if (again) this.wake();
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener("scroll", this.wake);
    window.removeEventListener("resize", this.onResize);
    this.canvas.remove();
  }
}

function acquire(root: HTMLElement) {
  let o = overlays.get(root);
  if (!o) {
    o = new Overlay(root);
    overlays.set(root, o);
  }
  return o;
}

function release(o: Overlay, fx: SandHeadingFx) {
  o.items.delete(fx);
  if (o.items.size) return;
  o.dispose();
  overlays.delete(o.root);
}

/* ---------------------------------------------------------------- grains */

interface Grains {
  n: number;
  hx: Float32Array;
  hy: Float32Array;
  u: Float32Array;
  start: Float32Array;
  fly: Float32Array;
  upwind: Float32Array;
  dy0: Float32Array;
  bulge: Float32Array;
  detach: Float32Array;
  accel: Float32Array;
  kick: Float32Array;
  lift: Float32Array;
  wob: Float32Array;
  phase: Float32Array;
  amp: Float32Array;
  fadeEnd: Float32Array;
  size: Float32Array;
  col: Uint8Array;
  /** Per-frame scratch: bucket index (255 = not drawn), screen position. */
  bucket: Uint8Array;
  sx: Float32Array;
  sy: Float32Array;
}

function makeGrains(n: number): Grains {
  const f = () => new Float32Array(n);
  return {
    n,
    hx: f(),
    hy: f(),
    u: f(),
    start: f(),
    fly: f(),
    upwind: f(),
    dy0: f(),
    bulge: f(),
    detach: f(),
    accel: f(),
    kick: f(),
    lift: f(),
    wob: f(),
    phase: f(),
    amp: f(),
    fadeEnd: f(),
    size: f(),
    col: new Uint8Array(n),
    bucket: new Uint8Array(n),
    sx: f(),
    sy: f(),
  };
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/* ------------------------------------------------------------- one heading */

export class SandHeadingFx {
  private overlay: Overlay | null = null;
  private grains: Grains | null = null;
  private styles: string[] = [];
  private ready = false;
  private disposed = false;
  private stale = false;
  private tier: Tier = bus.quality.value;
  private offX = 0;
  private offY = 0;
  private W = 0;
  private H = 0;
  private fontSize = 0;
  private form = 0;
  private blow = 0;
  private formOn = false;
  private blowOn = false;
  private airTop = 0;
  private lastT = -1;
  private masked = false;
  private maskLo = "";
  private maskHi = "";
  private ro: ResizeObserver | null = null;
  private unsub: (() => void) | null = null;
  private unsubMode: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = el.closest<HTMLElement>("[data-variation]") ?? document.body;
    this.overlay = acquire(root);
    this.overlay.items.add(this);
    this.unsub = bus.quality.subscribe((t) => {
      if (t === this.tier) return;
      this.tier = t;
      this.invalidate();
      this.overlay?.wake();
    });
    // Without WebGL the page is plain text throughout: leave the heading alone.
    this.unsubMode = bus.mode.subscribe((m) => {
      if (m === "fallback") this.dispose();
    });
    if (typeof ResizeObserver !== "undefined") {
      let first = true;
      this.ro = new ResizeObserver(() => {
        if (first) first = false;
        else this.invalidate();
        this.overlay?.wake();
      });
      this.ro.observe(el);
    }
    void this.start();
  }

  private get dissolve() {
    return GRAIN_CAP[this.tier] === 0;
  }

  private get formT() {
    return this.dissolve ? DISSOLVE_T : FORM_T;
  }

  private get blowT() {
    return this.dissolve ? DISSOLVE_T : BLOW_T;
  }

  private async start() {
    await fontsReady(this.el);
    if (this.disposed || !this.overlay) return;
    if (bus.mode.value === "fallback") {
      this.dispose();
      return;
    }
    if (!this.build()) return;
    // Settle the opening state without animating: in view = formed, above = blown, below = waiting for its gust.
    const r = this.el.getBoundingClientRect();
    const vh = window.innerHeight;
    if (r.top < vh) {
      this.formOn = true;
      this.form = this.formT;
      if (r.bottom <= 0) {
        this.blowOn = true;
        this.blow = this.blowT;
      }
    }
    this.airTop = r.top;
    this.ready = true;
    this.overlay.wake();
  }

  /** Measure the heading and sample its grains. */
  private build() {
    const el = this.el;
    const layout = measureGlyphs(el);
    if (!layout) return false;
    const rect = el.getBoundingClientRect();
    this.offX = layout.left - rect.left;
    this.offY = layout.top - rect.top;
    const sameShape = Math.abs(layout.width - this.W) < 0.5 && Math.abs(layout.height - this.H) < 0.5 && layout.fontSize === this.fontSize;
    this.W = layout.width;
    this.H = layout.height;
    this.fontSize = layout.fontSize;
    const cap = GRAIN_CAP[this.tier];
    if (!cap) {
      this.grains = null;
      return true;
    }
    if (sameShape && this.grains) return true;

    const scale = 2;
    const pad = 2;
    const raster = rasterizeGlyphs(layout, scale, pad);
    if (!raster) return false;
    const img = raster.ctx.getImageData(0, 0, raster.width, raster.height);
    let ink = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 127) ink++;
    const inkArea = ink / (scale * scale);
    const n = Math.round(Math.min(cap, Math.max(600, inkArea / 1.8)));
    const seed = hash(el.textContent ?? "");
    const s = sampleGrains(img, scale, pad, n, 0.32, seed);
    if (!s.count) return false;
    const G = makeGrains(s.count);
    const rnd = prng(seed ^ 0x9e3779b9);
    const base = Math.min(2.6, Math.max(1, Math.sqrt(s.inkArea / s.count) * 1.25));
    const W = Math.max(1, layout.width);
    const H = Math.max(1, layout.height);
    const vw = Math.max(320, window.innerWidth);
    const reach = Math.max(160, W * 0.6);
    for (let i = 0; i < s.count; i++) {
      const u = Math.min(1, Math.max(0, s.x[i] / W));
      G.hx[i] = s.x[i];
      G.hy[i] = s.y[i];
      G.u[i] = u;
      G.start[i] = u * FORM_SPREAD + rnd() * FORM_JITTER;
      G.fly[i] = FLY + rnd() * FLY_JITTER;
      G.upwind[i] = (0.3 + rnd()) * reach;
      G.dy0[i] = (rnd() - 0.5) * H * 2.4;
      G.bulge[i] = (rnd() - 0.5) * H * 1.6;
      G.detach[i] = u * BLOW_SPREAD + SOFT * BLOW_SPREAD + 0.03 + rnd() * BLOW_JITTER;
      G.accel[i] = vw * (0.22 + rnd() * 0.45);
      G.kick[i] = 20 + rnd() * 60;
      G.lift[i] = (rnd() - 0.62) * 120;
      G.wob[i] = 3 + rnd() * 5;
      G.phase[i] = rnd() * Math.PI * 2;
      G.amp[i] = 5 + rnd() * 16;
      G.fadeEnd[i] = 1 + rnd() * 0.6;
      const c = rnd();
      G.col[i] = c < 0.5 ? 0 : c < 0.78 ? 1 : c < 0.95 ? 2 : 3;
      G.size[i] = base * (0.7 + rnd() * 0.6) * (G.col[i] === 3 ? 1.25 : 1);
    }
    this.grains = G;
    this.styles = [];
    for (const [r, g, b] of [parseColor(getComputedStyle(el).color), ...TONES]) {
      for (let l = 1; l <= LEVELS; l++) this.styles.push(`rgba(${r},${g},${b},${(l / LEVELS).toFixed(2)})`);
    }
    return true;
  }

  invalidate() {
    this.stale = true;
  }

  /** One overlay frame: advance the clocks from the heading's place in the viewport, mask the text, draw the grains. */
  frame(t: number, g: CanvasRenderingContext2D | null, ov: Overlay): number {
    if (!this.ready) return 0;
    const dt = this.lastT < 0 ? 0 : Math.min(0.05, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.stale) {
      this.stale = false;
      const ft = this.formT;
      const bt = this.blowT;
      if (!this.build()) return 0;
      // A tier switch changes the clock lengths: keep the same relative progress.
      this.form = Math.min(this.formT, (this.form / ft) * this.formT);
      this.blow = Math.min(this.blowT, (this.blow / bt) * this.blowT);
    }
    const r = this.el.getBoundingClientRect();
    const vh = ov.h || window.innerHeight;
    const FT = this.formT;
    const BT = this.blowT;

    if (r.top >= vh) {
      // Below the viewport: wait for the next entry.
      this.formOn = false;
      this.form = 0;
      this.blowOn = false;
      this.blow = 0;
    } else if (r.bottom <= 0 && this.blow === 0) {
      // Jumped past without ever showing: settle as blown.
      this.formOn = true;
      this.form = FT;
      this.blowOn = true;
      this.blow = BT;
    } else {
      if (!this.formOn && r.top < vh * 0.86) this.formOn = true;
      // Blow once the heading touches the top edge; anchor links land it lower (the section padding), so they never do.
      if (r.top < vh * 0.05) this.blowOn = true;
      else if (r.top > vh * 0.11) this.blowOn = false;
    }
    const prevBlow = this.blow;
    if (this.formOn && this.form < FT) this.form = Math.min(FT, this.form + dt);
    if (this.blowOn) this.blow = Math.min(BT, this.blow + dt);
    else this.blow = Math.max(0, this.blow - dt * UNBLOW_SPEED);
    // Grains that leave the letters are caught by the air: they keep the screen height the heading had when the blow
    // began rather than scrolling away with the page.
    if (this.blow === 0 || (prevBlow === 0 && this.blowOn)) this.airTop = r.top;
    else if (!this.blowOn) this.airTop += (r.top - this.airTop) * (1 - Math.exp(-dt * 4));

    const dissolve = this.dissolve;
    const hi = this.form >= FT ? 9 : dissolve ? -0.3 + (1.6 * this.form) / FT : (this.form - REVEAL) / FORM_SPREAD;
    const lo = this.blow <= 0 ? -9 : dissolve ? -0.3 + (1.6 * this.blow) / BT : (this.blow - 0.02) / BLOW_SPREAD;
    this.mask(lo, hi);

    const forming = this.form > 0 && this.form < FT;
    const blowing = this.blow > 0 && this.blow < BT;
    const animating = (this.formOn && forming) || blowing;
    let drew = false;
    if (!dissolve && g && this.grains && (forming || blowing) && r.bottom > -vh && r.top < vh * 2) {
      drew = this.draw(g, ov, r, lo, hi);
    }
    return (drew ? DRAW : 0) | (animating ? AGAIN : 0);
  }

  /** The text shows between the blow front (lo) and the form front (hi), both in text widths. */
  private mask(lo: number, hi: number) {
    const el = this.el;
    if (lo <= -SOFT * 2 - 0.05 && hi >= 1 + SOFT * 2 + 0.05) {
      if (this.masked) {
        this.masked = false;
        el.removeAttribute("data-sand-fx");
        el.style.removeProperty("--sand-lo");
        el.style.removeProperty("--sand-hi");
        el.style.removeProperty("--sand-soft");
        this.maskLo = this.maskHi = "";
      }
      return;
    }
    const px = (u: number) => `${(this.offX + Math.max(-2, Math.min(3, u)) * this.W).toFixed(1)}px`;
    const l = px(lo);
    const h = px(hi);
    if (!this.masked) {
      this.masked = true;
      el.setAttribute("data-sand-fx", "");
      el.style.setProperty("--sand-soft", `${(SOFT * this.W).toFixed(1)}px`);
    }
    if (l !== this.maskLo) el.style.setProperty("--sand-lo", (this.maskLo = l));
    if (h !== this.maskHi) el.style.setProperty("--sand-hi", (this.maskHi = h));
  }

  private draw(g: CanvasRenderingContext2D, ov: Overlay, r: DOMRect, lo: number, hi: number) {
    const G = this.grains;
    if (!G) return false;
    const ft = this.form;
    const bt = this.blow;
    const dpr = ov.dpr;
    const ox = r.left + this.offX;
    const pageTop = r.top + this.offY;
    const airTop = this.airTop + this.offY;
    const maxX = ov.w + 40;
    const maxY = ov.h + 40;
    let any = false;
    for (let i = 0; i < G.n; i++) {
      G.bucket[i] = 255;
      const p = (ft - G.start[i]) / G.fly[i];
      if (p <= 0) continue;
      const pc = p >= 1 ? 1 : p;
      const exists = pc >= 0.25 ? 1 : pc * 4;
      const om = 1 - pc;
      const e = 1 - om * om * om;
      let x = G.hx[i] - (1 - e) * G.upwind[i];
      let y = G.hy[i] + (1 - e) * G.dy0[i] + Math.sin(pc * Math.PI) * G.bulge[i];
      const u = G.u[i];
      const text = (1 - smooth(hi - SOFT, hi + SOFT, u)) * smooth(lo - SOFT, lo + SOFT, u);
      let home = pc >= 1 ? 1 : smooth(0.85, 1, pc);
      let fade = 1;
      let k = 0;
      const q = bt - G.detach[i];
      if (q > 0) {
        x += q * q * G.accel[i] + q * G.kick[i];
        y += -q * q * G.lift[i] + Math.sin(q * G.wob[i] + G.phase[i]) * G.amp[i] * q;
        k = smooth(0, 0.9, q);
        fade = 1 - smooth(0.3, G.fadeEnd[i], q);
        home *= 1 - smooth(0, 0.08, q);
      }
      const a = exists * (1 - text * home) * fade;
      if (a < 0.04) continue;
      const sx = ox + x;
      const sy = pageTop + (airTop - pageTop) * k + y;
      if (sx < -40 || sy < -40 || sx > maxX || sy > maxY) continue;
      const level = a >= 1 ? LEVELS - 1 : Math.min(LEVELS - 1, (a * LEVELS) | 0);
      G.bucket[i] = G.col[i] * LEVELS + level;
      G.sx[i] = sx * dpr;
      G.sy[i] = sy * dpr;
      any = true;
    }
    if (!any) return false;
    for (let b = 0; b < this.styles.length; b++) {
      let open = false;
      for (let i = 0; i < G.n; i++) {
        if (G.bucket[i] !== b) continue;
        if (!open) {
          open = true;
          g.beginPath();
        }
        const s = G.size[i] * dpr;
        g.rect(G.sx[i] - s * 0.5, G.sy[i] - s * 0.5, s, s);
      }
      if (open) {
        g.fillStyle = this.styles[b];
        g.fill();
      }
    }
    return true;
  }

  dispose() {
    this.disposed = true;
    this.ready = false;
    this.unsub?.();
    this.unsub = null;
    this.unsubMode?.();
    this.unsubMode = null;
    this.ro?.disconnect();
    this.ro = null;
    if (this.overlay) release(this.overlay, this);
    this.overlay = null;
    const el = this.el;
    el.removeAttribute("data-sand-fx");
    el.style.removeProperty("--sand-lo");
    el.style.removeProperty("--sand-hi");
    el.style.removeProperty("--sand-soft");
  }
}
