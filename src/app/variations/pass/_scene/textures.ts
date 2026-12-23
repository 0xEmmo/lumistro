import { COBALT, INK, ORANGE, PAPER } from "./palette";
import { QR_ROWS } from "./qr";

/** Card faces are drawn at 640 px per world unit: a 1.6 × 2.45 unit card (CR80 proportions, portrait). */
export const FACE_W = 1024;
export const FACE_H = 1568;

/** Software-backed 2D canvases upload to WebGL without a GPU read-back. */
const CPU_CANVAS: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export type BadgeCopy = {
  first: string;
  last: string;
  role: string;
  company: string;
  location: string;
  email: string;
  site: string;
  links: { label: string; handle: string }[];
};

type Stretch =
  | "ultra-condensed"
  | "extra-condensed"
  | "condensed"
  | "semi-condensed"
  | "normal"
  | "semi-expanded"
  | "expanded"
  | "extra-expanded";

/** Used only where canvas ignores the variable font's width axis: approximate it with a horizontal scale. */
const STRETCH_FACTOR: Record<Stretch, number> = {
  "ultra-condensed": 0.64,
  "extra-condensed": 0.76,
  condensed: 0.88,
  "semi-condensed": 0.94,
  normal: 1,
  "semi-expanded": 1.06,
  expanded: 1.12,
  "extra-expanded": 1.22,
};

type TextStyle = {
  weight?: number;
  size: number;
  stretch?: Stretch;
  color?: string;
  align?: CanvasTextAlign;
  tracking?: number;
  maxWidth?: number;
};

/** Waits for every weight the badge uses, but never longer than three seconds. */
export async function ensureFonts(family: string): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const loads = [500, 600, 700, 800, 900].map((w) => document.fonts.load(`${w} 64px ${family}`));
  await Promise.race([Promise.allSettled(loads), new Promise((resolve) => setTimeout(resolve, 3000))]);
}

export class Typesetter {
  private readonly native: boolean;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly family: string,
  ) {
    this.native = this.detectNativeStretch();
  }

  private detectNativeStretch() {
    const ctx = this.ctx;
    if (!("fontStretch" in ctx)) return false;
    ctx.save();
    ctx.font = `900 100px ${this.family}`;
    ctx.fontStretch = "normal";
    const normal = ctx.measureText("HAMBURGEFONTS").width;
    ctx.fontStretch = "ultra-condensed";
    const narrow = ctx.measureText("HAMBURGEFONTS").width;
    ctx.restore();
    return narrow < normal * 0.9;
  }

  private apply(style: TextStyle) {
    const { weight = 400, size, stretch = "normal", tracking = 0 } = style;
    const ctx = this.ctx;
    ctx.font = `${weight} ${size}px ${this.family}`;
    let factor = 1;
    if (this.native) ctx.fontStretch = stretch;
    else factor = STRETCH_FACTOR[stretch];
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${tracking}px`;
    return factor;
  }

  measure(text: string, style: TextStyle) {
    const factor = this.apply(style);
    return this.ctx.measureText(text).width * factor;
  }

  /** The largest size up to style.size at which `text` fits in `maxWidth`. */
  fit(text: string, style: TextStyle, maxWidth: number) {
    const width = this.measure(text, style);
    return width > maxWidth ? (style.size * maxWidth) / width : style.size;
  }

  draw(text: string, x: number, y: number, style: TextStyle) {
    const size = style.maxWidth ? this.fit(text, style, style.maxWidth) : style.size;
    const factor = this.apply({ ...style, size });
    const ctx = this.ctx;
    ctx.fillStyle = style.color ?? INK;
    ctx.textAlign = style.align ?? "left";
    ctx.textBaseline = "alphabetic";
    if (factor === 1) {
      ctx.fillText(text, x, y);
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(factor, 1);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    return size;
  }
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The printed area keeps a paper margin all round, so the card's edge reads against the cobalt page. */
const INSET = 30;

function clipPrintArea(ctx: CanvasRenderingContext2D) {
  roundRectPath(ctx, INSET, INSET, FACE_W - INSET * 2, FACE_H - INSET * 2, 36);
  ctx.clip();
}

/** Where the holographic seal sits on the front, in face pixels: across the band's bottom edge. */
export const FOIL = { x: 858, y: 352, r: 80 };

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function drawAsterisk(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, width: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.restore();
}

/** Deterministic, decorative bars: same pattern on every load. */
function drawBarcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: string) {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619) >>> 0;
  const unit = 4;
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, unit, h);
  ctx.fillRect(x + unit * 2, y, unit, h);
  let cx = x + unit * 4;
  let bar = true;
  const end = x + w - unit * 4;
  while (cx < end) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const bw = (1 + (s >>> 29)) * unit * (bar ? 1 : 0.75);
    if (bar) ctx.fillRect(cx, y, Math.min(bw, end - cx), h);
    cx += bw;
    bar = !bar;
  }
  ctx.fillRect(x + w - unit * 3, y, unit, h);
  ctx.fillRect(x + w - unit, y, unit, h);
}

/** The portrait slot: a duotone halftone monogram, printed slightly out of register. */
function drawMonogram(ctx: CanvasRenderingContext2D, family: string, x: number, y: number, w: number, h: number) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 22);
  ctx.clip();
  ctx.fillStyle = ORANGE;
  ctx.fillRect(x, y, w, h);
  const light = ctx.createLinearGradient(x, y, x + w, y + h);
  light.addColorStop(0, "rgba(255,255,255,0.22)");
  light.addColorStop(1, "rgba(120,20,0,0.16)");
  ctx.fillStyle = light;
  ctx.fillRect(x, y, w, h);

  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const m = mask.getContext("2d", { willReadFrequently: true });
  if (!m) {
    ctx.restore();
    return;
  }
  const mt = new Typesetter(m, family);
  mt.draw("EB", w / 2, h * 0.86, {
    weight: 900,
    size: h * 0.98,
    stretch: "ultra-condensed",
    align: "center",
    maxWidth: w * 0.94,
    color: "#000",
    tracking: -4,
  });
  const data = m.getImageData(0, 0, w, h).data;
  const alphaAt = (px: number, py: number) => {
    const ix = Math.max(0, Math.min(w - 1, Math.round(px)));
    const iy = Math.max(0, Math.min(h - 1, Math.round(py)));
    return data[(iy * w + ix) * 4 + 3] / 255;
  };

  const step = 12;
  const rowStep = step * 0.866;
  let row = 0;
  for (let gy = step / 2; gy < h + step; gy += rowStep, row++) {
    for (let gx = row % 2 ? step : step / 2; gx < w + step; gx += step) {
      const d = step * 0.3;
      const a =
        (alphaAt(gx, gy) + alphaAt(gx - d, gy) + alphaAt(gx + d, gy) + alphaAt(gx, gy - d) + alphaAt(gx, gy + d)) / 5;
      const tone = a * (0.74 + 0.26 * (gy / h));
      const paperGrain = 0.16 * (gy / h) * (1 - gx / w) * (1 - gx / w);
      const v = Math.max(tone, paperGrain);
      if (v < 0.03) continue;
      const r = step * 0.58 * Math.sqrt(v);
      ctx.fillStyle = "rgba(42, 60, 240, 0.9)";
      circle(ctx, x + gx + 2.4, y + gy + 1.8, r * 0.96);
      ctx.fillStyle = INK;
      circle(ctx, x + gx, y + gy, r);
    }
  }
  ctx.restore();
}

function drawQR(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const n = QR_ROWS.length;
  const cell = Math.floor(size / n);
  const total = cell * n;
  const ox = Math.round(x + (size - total) / 2);
  const oy = Math.round(y + (size - total) / 2);
  ctx.fillStyle = INK;
  for (let r = 0; r < n; r++) {
    const line = QR_ROWS[r];
    for (let c = 0; c < n; c++) {
      if (line.charCodeAt(c) === 49) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    }
  }
}

/**
 * The front face. In 3D the holographic seal is separate geometry, so only its shadow is printed;
 * `printSeal` paints a flat seal instead, for the card without WebGL.
 */
export function drawFront(canvas: HTMLCanvasElement, family: string, copy: BadgeCopy, printSeal = false) {
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return;
  const ts = new Typesetter(ctx, family);
  const M = 72;
  const inner = FACE_W - M * 2;
  const muted = "rgba(14, 16, 32, 0.56)";
  const rule = "rgba(14, 16, 32, 0.14)";

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  // Header band and footer strip, inside the paper margin. The slot punch (real geometry) cuts
  // through the band at the top centre, so text keeps below 120 px.
  const band = 360;
  const stripH = 40;
  ctx.save();
  clipPrintArea(ctx);
  ctx.fillStyle = COBALT;
  ctx.fillRect(0, 0, FACE_W, band);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, band - 18, FACE_W, 18);
  ctx.fillRect(0, FACE_H - INSET - stripH, FACE_W, stripH);
  ctx.restore();
  ts.draw("lumistro", M, 282, {
    weight: 800,
    size: 118,
    stretch: "extra-expanded",
    color: PAPER,
    tracking: -3,
    maxWidth: 600,
  });
  ts.draw("Portfolio pass", FACE_W - M, 150, {
    weight: 600,
    size: 34,
    color: "rgba(246, 245, 241, 0.78)",
    align: "right",
  });
  ts.draw("2026", FACE_W - M, 222, { weight: 900, size: 74, stretch: "condensed", color: PAPER, align: "right" });
  // A soft shadow where the holographic seal will be stuck on.
  ctx.fillStyle = "rgba(14, 16, 32, 0.18)";
  circle(ctx, FOIL.x + 3, FOIL.y + 5, FOIL.r + 3);
  if (printSeal) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(FOIL.x, FOIL.y, FOIL.r, 0, Math.PI * 2);
    ctx.clip();
    const d = FOIL.r * 2;
    ctx.translate(FOIL.x, FOIL.y);
    ctx.rotate(-0.7);
    ctx.drawImage(drawFoilBands(), -d * 0.75, -d * 0.75, d * 1.5, d * 1.5);
    ctx.rotate(0.7);
    ctx.drawImage(drawFoilEmblem(), -FOIL.r, -FOIL.r, d, d);
    ctx.restore();
  }

  // Portrait slot and access list.
  const px = M;
  const py = 430;
  const pw = 420;
  const ph = 470;
  drawMonogram(ctx, family, px, py, pw, ph);

  const ax = px + pw + 52;
  const aw = FACE_W - M - ax;
  ts.draw("Access", ax, py + 30, { weight: 600, size: 32, color: muted });
  const zones = ["Web", "iOS", "Android", "API"];
  const rowH = (ph - 62) / zones.length;
  zones.forEach((zone, i) => {
    const ry = py + 62 + i * rowH;
    ctx.fillStyle = rule;
    ctx.fillRect(ax, ry, aw, 3);
    const box = 46;
    const by = ry + (rowH - box) / 2 + 2;
    ctx.fillStyle = COBALT;
    roundRectPath(ctx, ax, by, box, box, 9);
    ctx.fill();
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(ax + 12, by + 24);
    ctx.lineTo(ax + 20, by + 33);
    ctx.lineTo(ax + 35, by + 14);
    ctx.stroke();
    ts.draw(zone, ax + box + 24, ry + rowH / 2 + 25, { weight: 800, size: 70, stretch: "condensed", maxWidth: aw - box - 24 });
  });

  // Footer first, so the name block can be sized into the space that is left.
  const codeH = 80;
  const codeY = FACE_H - INSET - stripH - 34 - codeH;
  const footRule = codeY - 26;
  ctx.fillStyle = rule;
  ctx.fillRect(M, footRule, inner, 3);
  drawBarcode(ctx, M, codeY, 460, codeH, "0xEmmo");
  ts.draw(copy.location, FACE_W - M, codeY + 32, { weight: 700, size: 36, align: "right" });
  ts.draw("ID 0xEmmo", FACE_W - M, codeY + 76, { weight: 500, size: 32, color: muted, align: "right" });

  // Name, role and company.
  const nameStyle = { weight: 900, size: 128, stretch: "extra-expanded" as Stretch, tracking: -3 };
  const first = copy.first.toUpperCase();
  const last = copy.last.toUpperCase();
  const size = Math.min(ts.fit(first, nameStyle, inner), ts.fit(last, nameStyle, inner));
  const companyY = footRule - 46;
  const roleY = companyY - 58;
  const lastY = roleY - 76;
  const firstY = lastY - size * 0.93;
  ts.draw(first, M - 4, firstY, { ...nameStyle, size });
  ts.draw(last, M - 4, lastY, { ...nameStyle, size });
  ts.draw(copy.role, M, roleY, { weight: 500, size: 44, maxWidth: inner });
  ts.draw(copy.company, M, companyY, { weight: 700, size: 44, color: COBALT, maxWidth: inner });
}

export function drawBack(canvas: HTMLCanvasElement, family: string, copy: BadgeCopy) {
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return;
  const ts = new Typesetter(ctx, family);
  const M = 72;
  const inner = FACE_W - M * 2;
  const muted = "rgba(14, 16, 32, 0.56)";

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  const band = 330;
  const stripH = 40;
  ctx.save();
  clipPrintArea(ctx);
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, FACE_W, band);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, band - 18, FACE_W, 18);
  ctx.fillRect(0, FACE_H - INSET - stripH, FACE_W, stripH);
  ctx.restore();
  ts.draw("If found, please return to", M, 208, { weight: 500, size: 36, color: "rgba(246, 245, 241, 0.72)" });
  ts.draw(`${copy.first} ${copy.last}`, M, 276, {
    weight: 800,
    size: 70,
    stretch: "expanded",
    color: PAPER,
    tracking: -1,
    maxWidth: inner,
  });

  const qrSize = 560;
  const qrY = band + 70;
  drawQR(ctx, (FACE_W - qrSize) / 2, qrY, qrSize);
  const capY = qrY + qrSize + 78;
  ts.draw(copy.site, FACE_W / 2, capY, { weight: 800, size: 50, align: "center", stretch: "semi-expanded", maxWidth: inner });
  ts.draw("Scan to open the portfolio", FACE_W / 2, capY + 52, { weight: 500, size: 32, color: muted, align: "center" });

  const rows: [string, string][] = [["Email", copy.email], ...copy.links.map((l): [string, string] => [l.label, l.handle])];
  const rowH = 56;
  const startY = FACE_H - INSET - stripH - 50 - rowH * (rows.length - 1);
  ctx.fillStyle = "rgba(14, 16, 32, 0.14)";
  ctx.fillRect(M, startY - 58, inner, 3);
  rows.forEach(([label, value], i) => {
    const ry = startY + i * rowH;
    ts.draw(label, M, ry, { weight: 500, size: 32, color: muted });
    ts.draw(value, FACE_W - M, ry, { weight: 700, size: 34, align: "right", maxWidth: inner - 240 });
  });
}

/** One seamless repeat of the printed strap. Height maps to the strap's width. */
export function drawStrap(family: string, name: string, role: string): HTMLCanvasElement {
  const H = 128;
  const canvas = document.createElement("canvas");
  const probe = canvas.getContext("2d", CPU_CANVAS);
  if (!probe) return canvas;
  const style = { weight: 800, size: 50, stretch: "expanded" as Stretch, tracking: 1.5 };
  const a = name.toUpperCase();
  const b = role.toUpperCase();
  let ts = new Typesetter(probe, family);
  const wa = ts.measure(a, style);
  const wb = ts.measure(b, style);
  const gap = 42;
  const star = 30;
  const unit = wa + gap + star + gap + wb + gap + star + gap;
  const reps = Math.max(1, Math.round(2400 / unit));
  canvas.width = Math.ceil(unit * reps);
  canvas.height = H;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  ts = new Typesetter(ctx, family);

  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, 0, canvas.width, H);
  for (let y = 0; y < H; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? "rgba(255, 255, 255, 0.05)" : "rgba(60, 10, 0, 0.05)";
    ctx.fillRect(0, y, canvas.width, 2);
  }
  ctx.strokeStyle = "rgba(14, 16, 32, 0.32)";
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  for (const y of [13, H - 13]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const base = H / 2 + 18;
  let x = gap / 2;
  for (let i = 0; i < reps; i++) {
    ts.draw(a, x, base, { ...style, color: INK });
    x += wa + gap;
    drawAsterisk(ctx, x + star / 2, H / 2, star / 2, 6, INK);
    x += star + gap;
    ts.draw(b, x, base, { ...style, color: INK });
    x += wb + gap;
    drawAsterisk(ctx, x + star / 2, H / 2, star / 2, 6, INK);
    x += star + gap;
  }
  return canvas;
}

function hslToRgb(h: number, sat: number, l: number): [number, number, number] {
  const a = sat * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** Seamless rainbow bands for the holographic seal. The scene slides them as the card tilts. */
export function drawFoilBands(): HTMLCanvasElement {
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  const image = ctx.createImageData(S, S);
  const d = image.data;
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    const wave = 0.07 * Math.sin((TAU * 3 * y) / S);
    for (let x = 0; x < S; x++) {
      const u = x / S + wave;
      const hue = (((u % 1) + 1) % 1);
      const flash = Math.pow(Math.max(0, Math.sin(TAU * (u * 4 + y / S))), 12);
      const [r, g, b] = hslToRgb(hue, 0.92, 0.7 + 0.2 * flash);
      const i = (y * S + x) * 4;
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** The seal's embossed emblem and guilloche, on a transparent ground; it stays put over the bands. */
export function drawFoilEmblem(): HTMLCanvasElement {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  const c = S / 2;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(c, c, S * 0.475, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.2;
  for (let k = 0; k < 3; k++) {
    const r0 = S * (0.29 + k * 0.055);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.75 - k * 0.15})`;
    ctx.beginPath();
    for (let i = 0; i <= 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const r = r0 + S * 0.016 * Math.sin(a * (18 + k * 6) + k);
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  circle(ctx, c, c, S * 0.2);
  drawAsterisk(ctx, c, c, S * 0.13, 22, "rgba(255, 255, 255, 0.98)");
  return canvas;
}

/** Feathered edges across the strap's width, for its shadow (alpha maps read the green channel). */
export function drawSoftEdge(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "#000");
  g.addColorStop(0.38, "#fff");
  g.addColorStop(0.62, "#fff");
  g.addColorStop(1, "#000");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 64);
  return canvas;
}

/** Film thickness for the foil (read from the green channel): rings and sweeps give it rainbow bands. */
export function drawFoilThickness(): HTMLCanvasElement {
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  const sweep =
    "createConicGradient" in ctx
      ? ctx.createConicGradient(0, S / 2, S / 2)
      : (ctx as CanvasRenderingContext2D).createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  const stops = ["#000", "#fff", "#333", "#ddd", "#111", "#fff", "#000"];
  stops.forEach((c, i) => sweep.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = sweep;
  ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = "difference";
  for (let r = 8; r < S * 0.72; r += 14) {
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + ((r / 14) % 3) * 0.15})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

/** A blurred rounded rectangle on a transparent canvas, padded by `pad` world units on each side. */
export function drawSoftShadow(w: number, h: number, pad: number, radius: number): HTMLCanvasElement {
  const scale = 160;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((w + pad * 2) * scale);
  canvas.height = Math.round((h + pad * 2) * scale);
  const ctx = canvas.getContext("2d", CPU_CANVAS);
  if (!ctx) return canvas;
  // Draw the shape off-canvas and keep only its blurred shadow (works where ctx.filter does not).
  const shift = canvas.width * 2;
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = pad * scale * 0.7;
  ctx.shadowOffsetX = shift;
  ctx.fillStyle = "#fff";
  roundRectPath(ctx, pad * scale - shift, pad * scale, w * scale, h * scale, radius * scale);
  ctx.fill();
  return canvas;
}
