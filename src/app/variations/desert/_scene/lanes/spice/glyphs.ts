/*
 * Text as sand (#8 the sand name, #16 the sand headings): read an element's exact rendered layout one character at a
 * time (DOM ranges, so letter-spacing, kerning, text-transform and line breaks all match the real text), draw the
 * same glyphs into a canvas in the same font, and sample grain positions from the ink.
 */

export interface GlyphChar {
  ch: string;
  /** Left edge of the glyph's advance box, relative to the layout box (CSS px). */
  x: number;
  /** Alphabetic baseline, relative to the layout box (CSS px). */
  y: number;
  font: string;
}

export interface GlyphLayout {
  /** The layout box in client pixels when measured: the union of every character box. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Font size of the first character, CSS px. */
  fontSize: number;
  chars: GlyphChar[];
}

export interface GrainSample {
  count: number;
  /** Grain positions relative to the layout box (CSS px). */
  x: Float32Array;
  y: Float32Array;
  /** 1 where the grain sits on a glyph edge. */
  edge: Uint8Array;
  /** Ink area in CSS px², for sizing grains so they cover the letters. */
  inkArea: number;
}

let measureCanvas: HTMLCanvasElement | null = null;
function measureCtx() {
  if (!measureCanvas) measureCanvas = document.createElement("canvas");
  return measureCanvas.getContext("2d");
}

const transform = (s: string, t: string) => (t === "uppercase" ? s.toUpperCase() : t === "lowercase" ? s.toLowerCase() : s);

/** The canvas font shorthand for an element's computed style. */
export function canvasFont(cs: CSSStyleDeclaration) {
  return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
}

/** Wait until the element's font is ready (document.fonts.ready plus an explicit load of its face). */
export async function fontsReady(el: HTMLElement) {
  try {
    const cs = getComputedStyle(el);
    await document.fonts.load(canvasFont(cs), el.textContent ?? "A");
    await document.fonts.ready;
  } catch {
    /* no FontFace API: measure with whatever is there */
  }
}

/** Measure every visible character of `el`. Returns null when nothing is laid out (hidden, empty, detached). */
export function measureGlyphs(el: HTMLElement): GlyphLayout | null {
  const g = measureCtx();
  if (!g) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const raw: { ch: string; l: number; t: number; h: number; asc: number; desc: number; font: string }[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let fontSize = 0;
  const metrics = new Map<string, { asc: number; desc: number }>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    const parent = node.parentElement;
    if (!parent || !text.trim()) continue;
    const cs = getComputedStyle(parent);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const font = canvasFont(cs);
    let m = metrics.get(font);
    if (!m) {
      g.font = font;
      const tm = g.measureText("HgÉ");
      m = { asc: tm.fontBoundingBoxAscent || tm.actualBoundingBoxAscent, desc: tm.fontBoundingBoxDescent || tm.actualBoundingBoxDescent };
      metrics.set(font, m);
    }
    if (!fontSize) fontSize = parseFloat(cs.fontSize) || 16;
    const shown = transform(text, cs.textTransform);
    for (let i = 0; i < text.length; i++) {
      const ch = shown[i] ?? text[i];
      if (/\s/.test(ch)) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rects = range.getClientRects();
      if (!rects.length) continue;
      const r = rects[0];
      if (r.width <= 0 || r.height <= 0) continue;
      raw.push({ ch, l: r.left, t: r.top, h: r.height, asc: m.asc, desc: m.desc, font });
      minX = Math.min(minX, r.left);
      minY = Math.min(minY, r.top);
      maxX = Math.max(maxX, r.right);
      maxY = Math.max(maxY, r.bottom);
    }
  }
  range.detach();
  if (!raw.length) return null;
  const chars = raw.map((c) => ({
    ch: c.ch,
    x: c.l - minX,
    // The range box is the glyph's content area; centre the font's ascent + descent in it to find the baseline.
    y: c.t - minY + (c.h - (c.asc + c.desc)) / 2 + c.asc,
    font: c.font,
  }));
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY, fontSize, chars };
}

/** Draw a layout's glyphs (white on transparent) at `scale` device pixels per CSS px, with `pad` CSS px around it. */
export function rasterizeGlyphs(layout: GlyphLayout, scale: number, pad: number, canvas: HTMLCanvasElement = document.createElement("canvas")) {
  const w = Math.max(1, Math.ceil((layout.width + pad * 2) * scale));
  const h = Math.max(1, Math.ceil((layout.height + pad * 2) * scale));
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.fillStyle = "#fff";
  let font = "";
  for (const c of layout.chars) {
    if (c.font !== font) {
      font = c.font;
      g.font = font;
    }
    g.fillText(c.ch, c.x, c.y);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas, ctx: g, width: w, height: h };
}

/** A small seeded PRNG (mulberry32): the same text always gets the same grains. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sample `count` grains from a rasterized layout's ink (alpha > 50%). `edgeShare` of them sit on glyph edges, which
 * keeps letter shapes crisp with few grains. Positions are relative to the layout box, in CSS px.
 */
export function sampleGrains(img: ImageData, scale: number, pad: number, count: number, edgeShare = 0.3, seed = 7): GrainSample {
  const { width: w, height: h, data } = img;
  const ink: number[] = [];
  const edges: number[] = [];
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 127;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= 127) continue;
      const i = y * w + x;
      ink.push(i);
      if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) edges.push(i);
    }
  }
  const n = ink.length ? count : 0;
  const out: GrainSample = { count: n, x: new Float32Array(n), y: new Float32Array(n), edge: new Uint8Array(n), inkArea: ink.length / (scale * scale) };
  const rnd = prng(seed);
  for (let k = 0; k < n; k++) {
    const useEdge = edges.length > 0 && rnd() < edgeShare;
    const list = useEdge ? edges : ink;
    const i = list[Math.floor(rnd() * list.length)];
    const px = i % w;
    const py = (i - px) / w;
    out.x[k] = (px + rnd()) / scale - pad;
    out.y[k] = (py + rnd()) / scale - pad;
    out.edge[k] = useEdge ? 1 : 0;
  }
  return out;
}
