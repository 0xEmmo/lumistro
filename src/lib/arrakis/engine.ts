export type Shock = {
  x: number;
  y: number;
  start: number;
  intensity: number;
};

export type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  spice: boolean;
};

export type ArrakisSnapshot = {
  thumpCount: number;
  shockActive: number;
  lastShock: Shock | null;
  wormsign: boolean;
  wormsignProgress: number;
  seismographPeak: number;
  shaderOk: boolean;
  shaderBackend: "webgl2" | "canvas2d" | "none";
  muted: boolean;
  hud: string;
  hz: number;
};

type Listener = () => void;

const MAX_SHOCKS = 6;

class ArrakisEngine {
  thumpCount = 0;
  shocks: Shock[] = [];
  particles: Particle[] = [];
  wormsign = false;
  wormsignStart = 0;
  wormsignProgress = 0;
  pointer = { x: 0.5, y: 0.55 };
  scroll = 0;
  seismographPeak = 0;
  shaderOk = false;
  shaderBackend: ArrakisSnapshot["shaderBackend"] = "none";
  muted = false;
  flash = 0;
  shake = 0;
  seismoImpulse = 0;
  thumperStrike = 0;
  time = 0;
  hz = 0;
  hud = "THUMP #00 · 00 Hz · STANDBY";
  private listeners = new Set<Listener>();
  private t0 = 0;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
    this.publish();
  }

  publish() {
    if (typeof window === "undefined") return;
    const snap = this.snapshot();
    (window as Window & { __ARRAKIS__?: ArrakisSnapshot & { strike: (x?: number, y?: number) => void } }).__ARRAKIS__ = {
      ...snap,
      strike: (x = 0.5, y = 0.62) => this.strike(x, y),
    };
    const root = document.documentElement;
    root.dataset.thumpCount = String(this.thumpCount);
    root.dataset.wormsign = this.wormsign ? "true" : "false";
    root.dataset.shockActive = String(snap.shockActive);
    root.dataset.shader = this.shaderBackend;
    root.dataset.shaderOk = this.shaderOk ? "true" : "false";
    root.dataset.seismoPeak = this.seismographPeak.toFixed(3);
    root.dataset.hud = this.hud;
  }

  snapshot(): ArrakisSnapshot {
    const active = this.shocks.filter((s) => this.time - s.start < 2.55 && s.intensity > 0);
    return {
      thumpCount: this.thumpCount,
      shockActive: active.length,
      lastShock: active[active.length - 1] ?? this.shocks[this.shocks.length - 1] ?? null,
      wormsign: this.wormsign,
      wormsignProgress: this.wormsignProgress,
      seismographPeak: this.seismographPeak,
      shaderOk: this.shaderOk,
      shaderBackend: this.shaderBackend,
      muted: this.muted,
      hud: this.hud,
      hz: this.hz,
    };
  }

  setShader(ok: boolean, backend: ArrakisSnapshot["shaderBackend"]) {
    this.shaderOk = ok;
    this.shaderBackend = backend;
    this.publish();
  }

  setPointer(x: number, y: number) {
    this.pointer.x = x;
    this.pointer.y = y;
  }

  setScroll(v: number) {
    this.scroll = Math.min(1, Math.max(0, v));
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.emit();
  }

  tick(now: number) {
    if (!this.t0) this.t0 = now;
    this.time = (now - this.t0) / 1000;
    this.flash *= 0.86;
    this.shake *= 0.84;
    this.thumperStrike *= 0.82;
    this.seismoImpulse *= 0.94;
    this.seismographPeak *= 0.965;
    if (this.seismographPeak < 0.02) this.seismographPeak = 0.02 + Math.random() * 0.015;

    if (this.wormsign) {
      this.wormsignProgress = Math.min(1, (this.time - this.wormsignStart) / 5.0);
      if (this.wormsignProgress >= 1) {
        this.wormsignProgress = 1;
      }
    }

    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.00011;
      p.vx *= 0.992;
      p.life -= 1;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  strike(nx: number, ny: number) {
    this.thumpCount += 1;
    const shock: Shock = {
      x: nx,
      y: ny,
      start: this.time,
      intensity: 1,
    };
    this.shocks.push(shock);
    if (this.shocks.length > MAX_SHOCKS) this.shocks.shift();

    this.flash = 1;
    this.shake = 1;
    this.thumperStrike = 1;
    this.seismographPeak = 1;
    this.seismoImpulse = 1;
    this.hz = 38 + Math.round(Math.random() * 10);

    const n = String(this.thumpCount).padStart(2, "0");
    if (this.thumpCount >= 3) {
      if (!this.wormsign) {
        this.wormsign = true;
        this.wormsignStart = this.time;
        this.wormsignProgress = 0;
      }
      this.hud = "WORMSIGN DETECTED · BEARING 240°";
    } else {
      this.hud = `THUMP #${n} · ${this.hz} Hz · SEISMIC SPIKE`;
    }

    this.burst(nx, ny);
    this.emit();
  }

  burst(nx: number, ny: number) {
    const count = 110;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const speed = 1.6 + Math.random() * 5.4;
      this.particles.push({
        x: nx,
        y: ny,
        vx: (Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1) * 0.55 + (Math.random() - 0.3) * 2.2) * 0.0034,
        vy: (Math.sin(angle) * speed - Math.random() * 2.4) * 0.0038,
        life: 36 + Math.random() * 34,
        max: 70,
        size: 1.15 + Math.random() * 2.1,
        spice: Math.random() > 0.78,
      });
    }
  }

  shockUniforms(): Float32Array {
    const data = new Float32Array(MAX_SHOCKS * 4);
    for (let i = 0; i < MAX_SHOCKS; i++) {
      const s = this.shocks[i];
      if (!s) continue;
      data[i * 4] = s.x;
      data[i * 4 + 1] = 1 - s.y;
      data[i * 4 + 2] = s.start;
      data[i * 4 + 3] = s.intensity;
    }
    return data;
  }
}

export const engine = new ArrakisEngine();
