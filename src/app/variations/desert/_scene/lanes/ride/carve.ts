import * as THREE from "three";

/*
 * Canvas textures for the monoliths:
 * - the carve map: what is cut into a stone's front face (frame, name, numeral, rules). White is depth; the stone
 *   shader turns its slope into lit bevels and its depth into a dusty, shadowed cut;
 * - the outcome plate: a project's outcomes as glowing text, shown above its stone in spice vision.
 */

export interface FaceLayout {
  /** Face size in world units (width, full height including the buried foot). */
  w: number;
  h: number;
  /** Screenshot panel rectangle in face units, measured from the bottom-left corner. */
  panel: { x0: number; y0: number; x1: number; y1: number };
  /** Baseline height of the carved name, and the cap height. */
  nameY: number;
  nameH: number;
  /** Height of the numeral above the panel. */
  numeralY: number;
}

export interface CarveText {
  name: string;
  numeral: string;
  /** A small line under the name (e.g. category · year). */
  line: string;
  /** No screenshot: the panel is a carved field instead (the name repeats large). */
  blank: boolean;
}

/** Font families from the page's next/font variables, with safe fallbacks. */
export function pageFonts(root: Element | null) {
  let display = "";
  let body = "";
  try {
    if (root) {
      const cs = getComputedStyle(root);
      display = cs.getPropertyValue("--font-dd-display").trim();
      body = cs.getPropertyValue("--font-dd-body").trim();
    }
  } catch {
    /* no styles yet */
  }
  return {
    display: display ? `${display}, "Arial Black", sans-serif` : `"Arial Black", sans-serif`,
    body: body ? `${body}, system-ui, sans-serif` : "system-ui, sans-serif",
  };
}

/** Resolves when the display font can be drawn into a canvas (or after a short wait). */
export function fontsReady(display: string): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  const load = document.fonts.load(`700 64px ${display}`).then(
    () => undefined,
    () => undefined,
  );
  const wait = new Promise<void>((r) => setTimeout(r, 2500));
  return Promise.race([load, wait]);
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
export const numeral = (i: number) => ROMAN[i] ?? String(i + 1);

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "center" | "left") {
  // Manual letter spacing (canvas letterSpacing is not everywhere yet).
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let cx = align === "center" ? x - total / 2 : x;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, y);
    cx += widths[i] + spacing;
  }
  return total;
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, family: string, weight: number, maxPx: number, maxW: number, spacingEm: number) {
  let px = maxPx;
  for (let k = 0; k < 24; k++) {
    ctx.font = `${weight} ${px}px ${family}`;
    const w = ctx.measureText(text).width + px * spacingEm * Math.max(0, text.length - 1);
    if (w <= maxW) break;
    px *= 0.93;
  }
  return px;
}

/** The carve map for a stone's front face. Width in pixels; height follows the face's aspect. */
export function carveMap(layout: FaceLayout, text: CarveText, fonts: { display: string; body: string }, widthPx = 640): THREE.CanvasTexture {
  const W = widthPx;
  const H = Math.round((widthPx * layout.h) / layout.w);
  const k = W / layout.w;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  // Face units (y up from the foot) to canvas pixels (y down).
  const px = (x: number) => x * k;
  const py = (y: number) => H - y * k;
  const { panel } = layout;

  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(255,255,255,0.9)";
  ctx.lineJoin = "miter";

  // The panel's frame: a deep outer cut and a fine inner one, like a stele's border.
  const pad = 1.3 * k;
  ctx.shadowBlur = 4;
  ctx.lineWidth = 0.55 * k;
  ctx.strokeRect(px(panel.x0) - pad, py(panel.y1) - pad, px(panel.x1 - panel.x0) + pad * 2, px(panel.y1 - panel.y0) + pad * 2);
  ctx.lineWidth = 0.22 * k;
  ctx.shadowBlur = 2;
  const pad2 = 2.5 * k;
  ctx.strokeRect(px(panel.x0) - pad2, py(panel.y1) - pad2, px(panel.x1 - panel.x0) + pad2 * 2, px(panel.y1 - panel.y0) + pad2 * 2);
  // Corner notches.
  const notch = 1.6 * k;
  for (const [x, y] of [
    [panel.x0, panel.y0],
    [panel.x1, panel.y0],
    [panel.x0, panel.y1],
    [panel.x1, panel.y1],
  ]) {
    ctx.save();
    ctx.translate(px(x), py(y));
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-notch / 2, -notch / 2, notch, notch);
    ctx.restore();
  }

  // The numeral above the panel, between two rules.
  const midX = px(layout.w / 2);
  ctx.shadowBlur = 3;
  const numPx = Math.round(3.4 * k);
  ctx.font = `700 ${numPx}px ${fonts.display}`;
  ctx.textBaseline = "alphabetic";
  const nw = spaced(ctx, text.numeral, midX, py(layout.numeralY), numPx * 0.25, "center");
  ctx.lineWidth = 0.22 * k;
  const ry = py(layout.numeralY + 1.6);
  const gap = nw / 2 + 2.2 * k;
  ctx.beginPath();
  ctx.moveTo(px(panel.x0) - pad2, ry);
  ctx.lineTo(midX - gap, ry);
  ctx.moveTo(midX + gap, ry);
  ctx.lineTo(px(panel.x1) + pad2, ry);
  ctx.stroke();

  // The name, cut deep in wide capitals, fitted to the panel's width.
  const name = text.name.toUpperCase();
  const maxW = px(panel.x1 - panel.x0) + pad2 * 2;
  const namePx = fitFont(ctx, name, fonts.display, 700, layout.nameH * k * 1.38, maxW, 0.12);
  ctx.font = `700 ${namePx}px ${fonts.display}`;
  ctx.shadowBlur = 5;
  spaced(ctx, name, midX, py(layout.nameY), namePx * 0.12, "center");

  // A fine line of small type under the name.
  if (text.line) {
    const linePx = Math.round(1.55 * k);
    ctx.font = `600 ${linePx}px ${fonts.body}`;
    ctx.shadowBlur = 1.5;
    spaced(ctx, text.line.toUpperCase(), midX, py(layout.nameY - 3.1), linePx * 0.3, "center");
  }

  // Without a screenshot the panel becomes a carved field: the name again, large, in two lines if it must.
  if (text.blank) {
    ctx.shadowBlur = 6;
    const words = name.split(/\s+/);
    const lines = words.length > 1 && name.length > 9 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [name];
    const pw = px(panel.x1 - panel.x0) * 0.86;
    const ph = px(panel.y1 - panel.y0);
    let big = Math.min(ph / (lines.length * 1.3), 9 * k);
    for (const l of lines) big = Math.min(big, fitFont(ctx, l, fonts.display, 700, big, pw, 0.08));
    ctx.font = `700 ${big}px ${fonts.display}`;
    const cy = py((panel.y0 + panel.y1) / 2);
    lines.forEach((l, i) => {
      const y = cy + (i - (lines.length - 1) / 2) * big * 1.25 + big * 0.36;
      spaced(ctx, l, midX, y, big * 0.08, "center");
    });
    // Deep horizontal flutes either side of the field's centre line.
    ctx.lineWidth = 0.18 * k;
    ctx.shadowBlur = 1.5;
    for (let i = 0; i < 2; i++) {
      const y = i === 0 ? py(panel.y0) - ph * -0.1 : py(panel.y1) + ph * 0.1;
      ctx.beginPath();
      ctx.moveTo(px(panel.x0) + 2 * k, y);
      ctx.lineTo(px(panel.x1) - 2 * k, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Glowing outcome text for spice vision: up to three outcomes side by side. RGBA, premultiplied for additive use. */
export function outcomePlate(outcomes: readonly { value: string; label: string }[], fonts: { display: string; body: string }, widthPx = 1024): THREE.CanvasTexture {
  const items = outcomes.slice(0, 3);
  const W = widthPx;
  const H = Math.round(W * 0.42);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);
  const n = Math.max(items.length, 1);
  const colW = W / n;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  items.forEach((o, i) => {
    const cx = colW * (i + 0.5);
    // The value: big and white-hot with a spice halo.
    let vpx = Math.round(H * 0.3);
    ctx.font = `700 ${vpx}px ${fonts.display}`;
    while (ctx.measureText(o.value).width > colW * 0.86 && vpx > 12) {
      vpx -= 2;
      ctx.font = `700 ${vpx}px ${fonts.display}`;
    }
    ctx.shadowColor = "rgba(255,130,40,1)";
    ctx.shadowBlur = H * 0.06;
    ctx.fillStyle = "rgba(255,214,160,1)";
    ctx.fillText(o.value, cx, H * 0.42);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,248,236,1)";
    ctx.fillText(o.value, cx, H * 0.42);
    // A short rule, then the label wrapped to three lines at most.
    ctx.fillStyle = "rgba(255,150,70,0.9)";
    ctx.fillRect(cx - colW * 0.12, H * 0.5, colW * 0.24, Math.max(2, H * 0.008));
    const lpx = Math.round(H * 0.072);
    ctx.font = `500 ${lpx}px ${fonts.body}`;
    ctx.fillStyle = "rgba(190,226,255,0.95)";
    ctx.shadowColor = "rgba(80,170,255,0.9)";
    ctx.shadowBlur = H * 0.02;
    const words = o.label.split(/\s+/);
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width > colW * 0.84 && line) {
        lines.push(line);
        line = w;
      } else line = t;
    }
    if (line) lines.push(line);
    if (lines.length > 3) {
      lines.length = 3;
      lines[2] = `${lines[2].replace(/[\s,.;:]+\S*$/, "")}…`;
    }
    lines.forEach((l, j) => ctx.fillText(l, cx, H * 0.62 + j * lpx * 1.3));
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.premultiplyAlpha = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
