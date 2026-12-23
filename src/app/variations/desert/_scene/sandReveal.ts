/**
 * Screenshots arrive buried in sand. When one scrolls into view the wind erodes the cover from
 * the upwind edge and the grains at the erosion front blow off downwind.
 */

let tile: HTMLCanvasElement | null = null;

/** Wind ripples that meander, lit from the left: a long gentle stoss slope and a short shaded lee face. */
function sandTile() {
  if (tile) return tile;
  const size = 256;
  const TAU = Math.PI * 2;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = x / size;
      const v = y / size;
      // Every term repeats across the tile, so the pattern stays seamless.
      const warp =
        0.55 * Math.sin(TAU * (v * 2 + 0.15)) +
        0.35 * Math.sin(TAU * (u + v * 3) + 1.7) +
        0.2 * Math.sin(TAU * (u * 2 - v) + 0.4) +
        0.14 * Math.sin(TAU * (u * 3 + v * 5) + 2.6);
      const f = (((u * 22 + warp) % 1) + 1) % 1;
      const lee = f > 0.72 ? Math.min((f - 0.72) / 0.05, 1) * Math.min((1 - f) / 0.06, 1) : 0;
      const crest = Math.exp(-Math.pow((f - 0.7) / 0.05, 2));
      const n = Math.random();
      const swell = 0.04 * Math.sin(TAU * (u + v * 2) + 0.9);
      let b = 0.9 + 0.1 * f - 0.16 * lee + 0.07 * crest + swell + 0.12 * (n - 0.5);
      if (n > 0.988) b *= 0.66;
      if (n < 0.006) b *= 1.2;
      img.data[i] = Math.min(255, 214 * b);
      img.data[i + 1] = Math.min(255, 154 * b);
      img.data[i + 2] = Math.min(255, 96 * b);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tile = c;
  return c;
}

const MAX = 900;
const CELL = 5;

export class SandReveal {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private mask = document.createElement("canvas");
  private mctx: CanvasRenderingContext2D | null;
  private mdata: ImageData | null = null;
  private thresh = new Float32Array(0);
  private cols = 0;
  private rows = 0;
  private dpr = 1;
  private W = 0;
  private H = 0;
  private g = new Float32Array(MAX * 8);
  private count = 0;
  private progress = -0.12;
  private revealing = false;
  private covered = true;
  private raf = 0;
  private last = 0;
  private pattern: CanvasPattern | null = null;
  private wash: CanvasGradient | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.mctx = this.mask.getContext("2d");
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.round(r.width * this.dpr);
    this.H = Math.round(r.height * this.dpr);
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.cols = Math.ceil(r.width / CELL);
    this.rows = Math.ceil(r.height / CELL);
    this.mask.width = this.cols;
    this.mask.height = this.rows;
    this.mdata = this.mctx ? this.mctx.createImageData(this.cols, this.rows) : null;
    // Threshold field: mostly a sweep from the upwind (left) edge, broken up by coarse noise.
    const gx = 7;
    const gy = 5;
    const grid = Array.from({ length: (gx + 1) * (gy + 1) }, () => Math.random());
    this.thresh = new Float32Array(this.cols * this.rows);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const fx = (x / this.cols) * gx;
        const fy = (y / this.rows) * gy;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = fx - ix;
        const ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const a = grid[iy * (gx + 1) + ix];
        const b = grid[iy * (gx + 1) + ix + 1];
        const c = grid[(iy + 1) * (gx + 1) + ix];
        const d = grid[(iy + 1) * (gx + 1) + ix + 1];
        const n = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
        this.thresh[y * this.cols + x] = 0.6 * (x / this.cols) + 0.32 * n + 0.08 * Math.random();
      }
    }
    if (this.ctx) {
      this.pattern = this.ctx.createPattern(sandTile(), "repeat");
      const g = this.ctx.createLinearGradient(0, 0, this.W, this.H);
      g.addColorStop(0, "rgba(255, 236, 204, 0.18)");
      g.addColorStop(0.55, "rgba(255, 236, 204, 0)");
      g.addColorStop(1, "rgba(70, 36, 14, 0.24)");
      this.wash = g;
    }
    this.draw();
  }

  reveal() {
    if (this.revealing || !this.covered) return;
    this.revealing = true;
    this.start();
  }

  /** A passing gust: loose grains skate across the image. */
  gust() {
    if (this.covered && !this.revealing) return;
    for (let i = 0; i < 90; i++) {
      this.spawn(Math.random() * this.W * 0.3, Math.random() * this.H, 1.4);
    }
    this.start();
  }

  private start() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private spawn(x: number, y: number, speed = 1) {
    if (this.count >= MAX) return;
    const o = this.count * 8;
    const d = this.dpr;
    this.g[o] = x;
    this.g[o + 1] = y;
    this.g[o + 2] = (90 + Math.random() * 260) * d * speed;
    this.g[o + 3] = (-55 + Math.random() * 70) * d;
    this.g[o + 4] = 0.5 + Math.random() * 0.8;
    this.g[o + 5] = 0;
    this.g[o + 6] = (1 + Math.random() * 1.6) * d;
    this.g[o + 7] = 0.7 + Math.random() * 0.45;
    this.count++;
  }

  private tick = (now: number) => {
    this.raf = 0;
    const elapsed = Math.max((now - this.last) / 1000, 0);
    const dt = Math.min(elapsed, 0.05);
    this.last = now;
    if (this.revealing) {
      // The reveal keeps to the clock even when frames are slow; only the grains step finely.
      this.progress += Math.min(elapsed, 0.3) / 1.7;
      // Grains break loose along the erosion front.
      const p = this.progress;
      for (let k = 0; k < 260; k++) {
        const x = Math.floor(Math.random() * this.cols);
        const y = Math.floor(Math.random() * this.rows);
        const t = this.thresh[y * this.cols + x];
        if (Math.abs(t - p) < 0.022) this.spawn((x + Math.random()) * CELL * this.dpr, (y + Math.random()) * CELL * this.dpr);
      }
      if (p > 1.15) {
        this.revealing = false;
        this.covered = false;
      }
    }
    // Advance grains; compact the array as they expire.
    let w = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * 8;
      const age = this.g[o + 5] + dt;
      if (age >= this.g[o + 4]) continue;
      const vy = this.g[o + 3] + 60 * this.dpr * dt;
      const t = w * 8;
      this.g[t] = this.g[o] + this.g[o + 2] * dt;
      this.g[t + 1] = this.g[o + 1] + vy * dt;
      this.g[t + 2] = this.g[o + 2] * (1 - 0.6 * dt);
      this.g[t + 3] = vy;
      this.g[t + 4] = this.g[o + 4];
      this.g[t + 5] = age;
      this.g[t + 6] = this.g[o + 6];
      this.g[t + 7] = this.g[o + 7];
      w++;
    }
    this.count = w;
    this.draw();
    if (this.revealing || this.count > 0) this.raf = requestAnimationFrame(this.tick);
  };

  private draw() {
    const ctx = this.ctx;
    if (!ctx || !this.W) return;
    ctx.clearRect(0, 0, this.W, this.H);
    if (this.covered && this.mdata && this.mctx) {
      const d = this.mdata.data;
      const p = this.progress;
      for (let i = 0; i < this.thresh.length; i++) {
        const a = Math.min(Math.max((this.thresh[i] - p) / 0.06 + 0.5, 0), 1);
        d[i * 4 + 3] = a * 255;
      }
      this.mctx.putImageData(this.mdata, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.mask, 0, 0, this.W, this.H);
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = this.pattern ?? "#c9935c";
      ctx.fillRect(0, 0, this.W, this.H);
      if (this.wash) {
        ctx.globalCompositeOperation = "source-atop";
        ctx.fillStyle = this.wash;
        ctx.fillRect(0, 0, this.W, this.H);
      }
      // The drift's edge casts a soft shadow onto the screenshot it is uncovering.
      ctx.globalCompositeOperation = "destination-over";
      ctx.globalAlpha = 0.32;
      ctx.drawImage(this.mask, 3 * this.dpr, 2 * this.dpr, this.W, this.H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    for (let i = 0; i < this.count; i++) {
      const o = i * 8;
      const life = 1 - this.g[o + 5] / this.g[o + 4];
      const s = this.g[o + 7];
      ctx.fillStyle = `rgba(${Math.round(222 * s)},${Math.round(168 * s)},${Math.round(110 * s)},${(life * 0.95).toFixed(2)})`;
      const size = this.g[o + 6];
      ctx.fillRect(this.g[o], this.g[o + 1], size, size);
    }
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
