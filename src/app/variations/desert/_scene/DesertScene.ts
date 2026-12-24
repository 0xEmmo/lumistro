import * as THREE from "three";
import { bus, events } from "./bus";
import { DesertAudio } from "./audio";
import { clamp, DEG } from "./common";
import { Atmosphere } from "./core/atmosphere";
import { CameraDirector } from "./core/camera";
import { DomService } from "./core/dom";
import { GroundService } from "./core/ground";
import { InputService } from "./core/input";
import { PostChain } from "./core/post";
import { QualityService } from "./core/quality";
import { SandPool } from "./core/sandPool";
import { ScrollModel } from "./core/scroll";
import { TimeService } from "./core/time";
import type { ApiRegistry, Ctx, Frame, QualityBudget, SceneData, System, SystemApis, ViewUniforms } from "./core/types";
import { createSystems } from "./systems";

/*
 * The orchestrator (core, frozen). It owns the renderer, scene, camera, clock and frame loop, builds the services
 * (ctx), and runs the systems from systems/index.ts in order. Any throw from a system is logged once and disables
 * only that system. See CONTRACT.md.
 */

type Entry = { sys: System; enabled: boolean; ready: boolean; initBudget: QualityBudget | null };
type MutableFrame = { -readonly [K in keyof Frame]: Frame[K] };

class Registry implements ApiRegistry {
  private map = new Map<keyof SystemApis, unknown>();
  provide<K extends keyof SystemApis>(key: K, api: SystemApis[K]) {
    this.map.set(key, api);
  }
  get<K extends keyof SystemApis>(key: K): SystemApis[K] | undefined {
    return this.map.get(key) as SystemApis[K] | undefined;
  }
  clear() {
    this.map.clear();
  }
}

export class DesertScene {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private reduced: boolean;
  private quality: QualityService;
  private time: TimeService;
  private director: CameraDirector;
  private atmosphere: Atmosphere;
  private ground: GroundService;
  private input: InputService;
  private scroll: ScrollModel;
  private post: PostChain;
  private sand: SandPool;
  private dom: DomService;
  private audio: DesertAudio;
  private view: ViewUniforms;
  private api = new Registry();
  private ctx: Ctx;
  private entries: Entry[] = [];
  private frame: MutableFrame;
  private frameRef = { frame: 0 };
  private fwd = new THREE.Vector3();
  private bufferH = 1;
  private bufferW = 1;

  private raf = 0;
  private staticRaf = 0;
  private scrollRaf = 0;
  private last = 0;
  private lastMeasure = 0;
  private paused = false;
  private disposed = false;
  private started = false;
  private revealed = false;
  private inFrame = false;
  /** Compile every material in the scene, hidden ones included, once the loop has drawn a couple of frames. */
  private needsCompile = true;
  /** Materials from the last precompile, and the frame at which their programs get their first-use checks. */
  private compiled: Set<THREE.Material> | null = null;
  private firstUseAt = 0;
  private unsubs: (() => void)[] = [];
  private resizeObs: ResizeObserver | null = null;

  static create(canvas: HTMLCanvasElement, data: SceneData | null = null): DesertScene | null {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (!gl) return null;
    try {
      return new DesertScene(canvas, gl, data);
    } catch (err) {
      console.error("[desert] the scene failed to start", err);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, data: SceneData | null) {
    this.canvas = canvas;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let search: URLSearchParams | null = null;
    try {
      search = new URLSearchParams(window.location.search);
    } catch {
      search = null;
    }
    const ff = clamp(Number(search?.get("ff")) || 1, 1, 12);

    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl });
    this.renderer.setPixelRatio(1);
    this.renderer.autoClear = true;

    this.quality = new QualityService(gl, { search, reduced: this.reduced });
    this.time = new TimeService(ff);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 6000);
    this.director = new CameraDirector(this.camera);
    this.atmosphere = new Atmosphere();
    this.scene.add(this.atmosphere.sunLight, this.atmosphere.skyLight);
    this.ground = new GroundService(this.renderer, this.quality.budget);
    this.input = new InputService(canvas, this.camera, this.ground.height, this.frameRef);
    this.scroll = new ScrollModel(this.reduced);
    this.post = new PostChain(this.renderer, this.atmosphere, this.director, this.ground.height, this.quality.budget);
    this.view = { uPxScale: { value: 500 }, uResolution: { value: new THREE.Vector2(1, 1) } };
    this.sand = new SandPool(this.atmosphere.uniforms, this.view, this.quality.budget.sandCapacity);
    this.scene.add(this.sand.points);
    this.dom = new DomService(canvas, data, this.renderer);

    const soundOn = !this.reduced;
    this.audio = new DesertAudio(soundOn);
    bus.sound.set(soundOn);
    bus.phase.set("idle");
    bus.quality.set(this.quality.tier);
    if (this.dom.root) this.dom.root.dataset.quality = this.quality.tier;

    this.frame = {
      dt: 0,
      realDt: 0,
      time: 0,
      realTime: 0,
      timeScale: this.time.timeScale,
      index: 0,
      scroll: this.scroll,
      input: this.input,
      quality: this.quality.budget,
      reduced: this.reduced,
    };

    this.ctx = {
      renderer: this.renderer,
      scene: this.scene,
      canvas,
      camera: this.director,
      atmosphere: this.atmosphere,
      ground: this.ground,
      post: this.post,
      events,
      bus,
      scroll: this.scroll,
      input: this.input,
      time: this.time,
      quality: this.quality,
      dom: this.dom,
      sand: this.sand,
      audio: this.audio,
      view: this.view,
      api: this.api,
      reduced: this.reduced,
      requestFrame: () => this.requestFrame(),
    };

    // Size first, so systems can place things against the real viewport in init.
    this.measureSize();
    this.director.setAspect(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight));
    this.scroll.measure();

    for (const sys of createSystems()) {
      const entry: Entry = { sys, enabled: true, ready: true, initBudget: this.quality.budget };
      this.entries.push(entry);
      try {
        const r = sys.init(this.ctx);
        if (r && typeof (r as Promise<void>).then === "function") {
          entry.ready = false;
          (r as Promise<void>).then(
            () => this.onAsyncReady(entry),
            (err: unknown) => this.fail(entry, "init", err),
          );
        }
      } catch (err) {
        this.fail(entry, "init", err);
      }
    }

    this.unsubs.push(
      bus.sound.subscribe((on) => this.audio.setEnabled(on)),
      this.quality.onChange(this.onQuality),
      this.quality.onScale(() => this.resize()),
      this.director.onFov(() => this.updatePxScale()),
    );
    document.addEventListener("visibilitychange", this.onVisibility);
    if (this.reduced) window.addEventListener("scroll", this.onReducedScroll, { passive: true });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();

    if (this.reduced) {
      this.step(0);
      this.started = true;
      this.reveal("static");
    } else {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  /* ------------------------------------------------------------ systems */

  private fail(entry: Entry, phase: string, err: unknown) {
    if (!entry.enabled) return;
    entry.enabled = false;
    const name = entry.sys.name;
    console.error(`[desert] system "${name}" threw in ${phase} and was disabled`, err);
    try {
      entry.sys.dispose();
    } catch {
      /* it is already broken; keep going */
    }
    this.director.dropOwner(name);
    this.dom.dropOwner(name);
    this.time.clearScale(name);
  }

  private onAsyncReady(entry: Entry) {
    if (this.disposed || !entry.enabled) return;
    entry.ready = true;
    this.needsCompile = true;
    try {
      if (entry.initBudget !== this.quality.budget) entry.sys.setQuality?.(this.quality.budget);
      entry.sys.resize?.(this.bufferW, this.bufferH);
    } catch (err) {
      this.fail(entry, "init", err);
    }
  }

  /* ------------------------------------------------------------- sizing */

  private measureSize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.quality.setViewport(w, h);
    const pr = this.quality.pixelRatio;
    this.bufferW = Math.max(1, Math.round(w * pr));
    this.bufferH = Math.max(1, Math.round(h * pr));
    return { w, h };
  }

  private resize = () => {
    if (this.disposed) return;
    const { w, h } = this.measureSize();
    const bw = this.bufferW;
    const bh = this.bufferH;
    this.renderer.setSize(bw, bh, false);
    this.director.setAspect(w, h);
    this.post.setSize(bw, bh);
    this.view.uResolution.value.set(bw, bh);
    this.updatePxScale();
    for (const e of this.entries) {
      if (!e.enabled || !e.ready || !e.sys.resize) continue;
      try {
        e.sys.resize(bw, bh);
      } catch (err) {
        this.fail(e, "resize", err);
      }
    }
    this.scroll.measure();
    if (this.reduced && this.started) this.requestFrame();
  };

  /** Point sprites size themselves in pixels per world unit at distance 1. */
  private updatePxScale() {
    this.view.uPxScale.value = this.bufferH / (2 * Math.tan((this.camera.fov * DEG) / 2));
  }

  private onQuality = (q: QualityBudget, prev: QualityBudget, reason: "detect" | "watchdog" | "override") => {
    if (this.disposed) return;
    this.post.setQuality(q);
    this.ground.setQuality(q);
    this.sand.setCapacity(q.sandCapacity);
    this.frame.quality = q;
    for (const e of this.entries) {
      if (!e.enabled || !e.ready || !e.sys.setQuality) continue;
      try {
        e.sys.setQuality(q);
      } catch (err) {
        this.fail(e, "setQuality", err);
      }
    }
    this.resize();
    this.needsCompile = true;
    bus.quality.set(q.tier);
    if (this.dom.root) this.dom.root.dataset.quality = q.tier;
    events.emit("qualityChange", { tier: q.tier, prev: prev.tier, reason });
  };

  /* -------------------------------------------------------------- frames */

  private onVisibility = () => {
    this.paused = document.hidden;
    if (!this.paused) {
      this.last = performance.now();
      this.quality.resetWatch();
    }
  };

  /** Reduced motion has no loop: keep the scroll model current (zone events still fire) and draw only on request. */
  private onReducedScroll = () => {
    if (this.scrollRaf || this.disposed) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = 0;
      const now = performance.now();
      if (now - this.lastMeasure > 500) {
        this.lastMeasure = now;
        this.scroll.measure();
      }
      this.scroll.update(0);
    });
  };

  private requestFrame() {
    if (!this.reduced || this.disposed || this.inFrame || this.staticRaf) return;
    this.staticRaf = requestAnimationFrame(() => {
      this.staticRaf = 0;
      if (!this.disposed) this.step(0);
    });
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const ms = now - this.last;
    this.last = now;
    if (this.paused) return;
    this.step(ms / 1000);
    this.started = true;
    this.quality.sample(ms);
    if (!this.revealed) this.reveal("webgl");
    if (this.needsCompile && this.time.frame >= 2) this.precompile();
    else if (this.compiled && this.time.frame >= this.firstUseAt) this.firstUse();
  };

  /**
   * Hand every material to the driver now (three's compile covers invisible objects too), so a mesh that first
   * shows mid-sequence (the thumper, the worm, its dust) does not stall that frame on a shader compile. Programs
   * are keyed by the render target's colour space and tone mapping, so compile against the post chain's scene
   * target, where the scene is really drawn.
   */
  private precompile() {
    this.needsCompile = false;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    try {
      r.setRenderTarget(this.post.sceneTarget);
      this.compiled = r.compile(this.scene, this.camera);
      this.firstUseAt = this.time.frame + 30;
    } catch (err) {
      console.warn("[desert] shader precompile failed", err);
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /**
   * Half a second later, when the driver has had time to finish, run each program's first-use checks (three reads
   * the link status and info logs then, which waits on the GPU), so they do not land on the frame a mesh first shows.
   */
  private firstUse() {
    const mats = this.compiled;
    this.compiled = null;
    if (!mats) return;
    try {
      for (const m of mats) {
        const p = (this.renderer.properties.get(m) as { currentProgram?: { getUniforms(): unknown } }).currentProgram;
        p?.getUniforms();
      }
    } catch (err) {
      console.warn("[desert] shader warm-up failed", err);
    }
  }

  private reveal(mode: "webgl" | "static") {
    this.revealed = true;
    this.canvas.dataset.ready = "true";
    bus.mode.set(mode);
  }

  private step(rawSeconds: number) {
    this.inFrame = true;
    try {
      this.runFrame(rawSeconds);
    } finally {
      this.inFrame = false;
    }
  }

  private runFrame(rawSeconds: number) {
    const t = this.time;
    t.advance(rawSeconds);
    this.frameRef.frame = t.frame;
    this.atmosphere.uniforms.uTime.value = t.time;
    if (t.frame % 45 === 0) this.scroll.measure();
    this.scroll.update(t.realDt);
    this.input.beginFrame();

    const f = this.frame;
    f.dt = t.dt;
    f.realDt = t.realDt;
    f.time = t.time;
    f.realTime = t.realTime;
    f.timeScale = t.timeScale;
    f.index = t.frame;
    f.quality = this.quality.budget;

    const entries = this.entries;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e.enabled || !e.ready) continue;
      try {
        e.sys.update(f);
      } catch (err) {
        this.fail(e, "update", err);
      }
    }

    this.director.resolve(f.dt, f.realDt, f.time, this.input, this.reduced);

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e.enabled || !e.ready || !e.sys.lateUpdate) continue;
      try {
        e.sys.lateUpdate(f);
      } catch (err) {
        this.fail(e, "lateUpdate", err);
      }
    }

    this.atmosphere.commit();
    this.ground.update(f.dt, this.camera, this.director.forward(this.fwd));
    this.sand.flush();
    this.post.update(f);
    this.post.render(this.scene, this.camera, f);
  }

  /* ------------------------------------------------------------ teardown */

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.staticRaf);
    cancelAnimationFrame(this.scrollRaf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("scroll", this.onReducedScroll);
    this.resizeObs?.disconnect();
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i];
      if (!e.enabled) continue;
      e.enabled = false;
      try {
        e.sys.dispose();
      } catch (err) {
        console.error(`[desert] system "${e.sys.name}" threw in dispose`, err);
      }
    }
    this.entries = [];
    this.api.clear();
    this.input.dispose();
    this.post.dispose();
    this.ground.dispose();
    this.scene.remove(this.sand.points, this.atmosphere.sunLight, this.atmosphere.skyLight);
    this.sand.dispose();
    this.dom.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.dom.root) delete this.dom.root.dataset.quality;
    bus.phase.set("idle");
    bus.mode.set("loading");
    bus.letterbox.set(false);
    bus.caption.set("");
    bus.trance.set(0);
    bus.rideIndex.set(-1);
    bus.rideProgress.set(0);
    bus.storm.set(0);
  }
}
