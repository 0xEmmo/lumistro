import * as THREE from "three";
import type { KeyDef } from "./layout";
import { capTop } from "./geometry";

/** The "Glacier" colourway. */
export const CAP_COLORS = {
  alpha: "#EDEBE6",
  mod: "#5D6B85",
  accent: "#FF5A2C",
  macro: "#FF5A2C",
} as const;

const LEGEND = {
  alpha: "#22262d",
  mod: "#f6f4ef",
  accent: "#22262d",
  macro: "#22262d",
} as const;

export type Cell = { u0: number; v0: number; u1: number; v1: number };

export type Atlas = {
  map: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  cells: Map<string, Cell>;
  redraw: () => void;
  dispose: () => void;
};

const PX = 210; // pixels per key unit on the printable top
const PAD = 12;
const WIDTH = 2048;

type Placed = { key: KeyDef; x: number; y: number; w: number; h: number };

function pack(keys: KeyDef[]): { placed: Placed[]; height: number } {
  const sized = keys.map((key) => {
    const t = capTop(key.w, key.d, key.row, key.kind === "macro");
    return { key, w: Math.ceil(2 * t.a * PX), h: Math.ceil(2 * t.b * PX) };
  });
  sized.sort((a, b) => b.h - a.h || b.w - a.w);
  const placed: Placed[] = [];
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const s of sized) {
    const cw = s.w + PAD * 2;
    const ch = s.h + PAD * 2;
    if (x + cw > WIDTH) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    placed.push({ key: s.key, x: x + PAD, y: y + PAD, w: s.w, h: s.h });
    x += cw;
    shelf = Math.max(shelf, ch);
  }
  return { placed, height: Math.ceil((y + shelf) / 4) * 4 };
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, size: number, max: number) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 8 && ctx.measureText(text).width > max) {
    s -= 1;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

function arrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, dir: string) {
  const angle = { "↑": 0, "→": Math.PI / 2, "↓": Math.PI, "←": -Math.PI / 2 }[dir] ?? 0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.55);
  ctx.lineTo(size * 0.5, size * 0.35);
  ctx.lineTo(-size * 0.5, size * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawLegend(ctx: CanvasRenderingContext2D, p: Placed, mono: string, ink: string) {
  const { key, x, y, w, h } = p;
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (key.legend === "none") return;

  if (key.legend === "macro") {
    const inset = h * 0.12;
    ctx.font = `600 ${Math.round(h * 0.16)}px ${mono}`;
    ctx.textBaseline = "top";
    ctx.fillText(key.sub ?? "", x + inset, y + inset);
    ctx.textBaseline = "alphabetic";
    fitFont(ctx, key.label, 700, mono, Math.round(h * 0.22), w - inset * 2);
    ctx.fillText(key.label, x + inset, y + h - inset * 1.1);
    return;
  }

  if (key.legend === "corner") {
    const inset = h * 0.14;
    ctx.textBaseline = "top";
    fitFont(ctx, key.label, 600, mono, Math.round(h * 0.21), w - inset * 2);
    ctx.fillText(key.label, x + inset, y + inset);
    return;
  }

  // Centred legends.
  const cx = x + w / 2;
  if (["↑", "↓", "←", "→"].includes(key.label)) {
    arrow(ctx, cx, y + h / 2, h * 0.26, key.label);
    return;
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (key.sub) {
    ctx.font = `500 ${Math.round(h * 0.25)}px ${mono}`;
    ctx.fillText(key.sub, cx, y + h * 0.3);
    ctx.font = `600 ${Math.round(h * 0.31)}px ${mono}`;
    ctx.fillText(key.label, cx, y + h * 0.68);
    return;
  }
  ctx.font = `600 ${Math.round(h * 0.42)}px ${mono}`;
  ctx.fillText(key.label, cx, y + h * 0.53);
}

/**
 * Prints every legend into one atlas, plus a matching glow mask (legends bright, caps dim)
 * that drives the shine-through glow when a key is pressed.
 */
export function buildAtlas(keys: KeyDef[], mono: string, anisotropy: number): Atlas {
  const { placed, height } = pack(keys);
  const colour = document.createElement("canvas");
  const glowCanvas = document.createElement("canvas");
  colour.width = glowCanvas.width = WIDTH;
  colour.height = glowCanvas.height = height;
  const c = colour.getContext("2d")!;
  const g = glowCanvas.getContext("2d")!;

  const cells = new Map<string, Cell>();
  for (const p of placed) {
    cells.set(p.key.id, {
      u0: p.x / WIDTH,
      u1: (p.x + p.w) / WIDTH,
      v1: 1 - p.y / height,
      v0: 1 - (p.y + p.h) / height,
    });
  }

  const map = new THREE.CanvasTexture(colour);
  const glow = new THREE.CanvasTexture(glowCanvas);
  for (const t of [map, glow]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
  }

  const redraw = () => {
    c.clearRect(0, 0, WIDTH, height);
    g.fillStyle = "#000";
    g.fillRect(0, 0, WIDTH, height);
    for (const p of placed) {
      const kind = p.key.kind;
      c.fillStyle = CAP_COLORS[kind];
      c.fillRect(p.x - PAD, p.y - PAD, p.w + PAD * 2, p.h + PAD * 2);
      drawLegend(c, p, mono, LEGEND[kind]);
      g.fillStyle = "#262626";
      g.fillRect(p.x - PAD, p.y - PAD, p.w + PAD * 2, p.h + PAD * 2);
      drawLegend(g, p, mono, "#ffffff");
    }
    map.needsUpdate = true;
    glow.needsUpdate = true;
  };
  redraw();

  return {
    map,
    glow,
    cells,
    redraw,
    dispose: () => {
      map.dispose();
      glow.dispose();
      colour.width = colour.height = 0;
      glowCanvas.width = glowCanvas.height = 0;
    },
  };
}

/** A soft rounded-rectangle shadow, drawn once with canvas shadow blur. */
export function shadowTexture(aspect: number): THREE.CanvasTexture {
  const W = 512;
  const H = Math.max(64, Math.round(W / aspect));
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;
  const blur = Math.round(Math.min(W, H) * 0.16);
  const inset = blur * 1.25;
  ctx.shadowColor = "rgba(0,0,0,1)";
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = W * 2;
  ctx.fillStyle = "#000";
  const r = Math.min(W, H) * 0.08;
  const x = inset - W * 2;
  const y = inset;
  const w = W - inset * 2;
  const h = H - inset * 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
