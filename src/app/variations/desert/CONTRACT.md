# Deep Desert engine contract (Phase B)

Paths are relative to `src/app/variations/desert/`. The core APIs below are frozen: lanes code against them, and
nothing here is renamed. If a lane needs a hook that is missing, it adds a small documented extension point in its own
files (see "Extending") or names it in its report.

## 1. Architecture

```
DesertPage (server) ── buildSceneData() ──> <Scene data> (client) ──> DesertScene.create(canvas, data)
DesertScene  = renderer + scene + camera + clock + loop + services (Ctx) + systems (systems/index.ts, in order)

per frame:
  time.advance(rawSeconds)            // raw clamped to [0, 0.05] s, then × timeScale
  atmosphere.uniforms.uTime = f.time
  scroll.measure()                    // every 45 frames (and on resize)
  scroll.update(f.realDt)             // may emit sectionChange, sets bus.section
  input.beginFrame()                  // swaps f.input.clicks
  for sys of systems: sys.update(f)   // registry order
  camera.resolve()                    // writes the THREE camera once
  for sys of systems: sys.lateUpdate?(f)
  atmosphere.commit()                 // composes uniforms, mirrors timeOfDay + trance to the bus
  ground.update()                     // field relax + stamps + glow decals
  sand.flush()
  post.update(f); post.render(scene, camera, f)
  quality.sample(frameMs)             // watchdog (skipped when locked)
```

Error isolation: a throw from `init`, `update`, `lateUpdate`, `resize` or `setQuality` logs
`[desert] system "<name>" threw in <phase> and was disabled` once, calls that system's `dispose()`, and drops
everything it owned by id: `camera.dropOwner(name)`, `dom.dropOwner(name)`, `time.clearScale(name)`.
Post passes and event listeners are isolated the same way: they are disabled or removed alone.

Reduced motion (`ctx.reduced`): there is no loop. Systems get one `update` with `dt = 0` at start, on resize and after
`ctx.requestFrame()`. `f.scroll.stage` is pinned to 0, the scroll model still updates on scroll (zone events fire),
sound starts off. No automatic camera moves, no forced transitions: crossfade instead.

## 2. Files: who owns what

Each lane keeps its implementation in its lane folders and wires it in through its stubs. A stub keeps its export name
(systems) or its default export and props (components), for example
`export { RideSystem } from "../lanes/ride/RideSystem";` or `export { default } from "./ui/ride/WorkRide";`.

| Lane | Systems (`_scene/systems/`) | Scene modules (`_scene/`) | Root UI stubs | CSS modules | Lane folders |
|---|---|---|---|---|---|
| L1 cinema (#2 #4 #5 #14, finale) | `thumper.ts` `worm.ts` `curtain.ts` `finale.ts` `cinematics.ts` `swallow.ts` `colossus.ts` | `worm.ts` `curtain.ts` `thumper.ts` | `HeroControls.tsx` `TitleFade.tsx` `Letterbox.tsx` `Captions.tsx` `SwallowZone.tsx` | `cinema.module.css` | `_scene/lanes/cinema/` `ui/cinema/` `lab/cinema/` |
| L2 ground (#3 #12 #17) | `footprints.ts` `hunt.ts` `tilt.ts` | | `HuntHint.tsx` | `ground.module.css` | `_scene/lanes/ground/` `ui/ground/` `lab/ground/` |
| L3 sky (#9 #10 #11) | `sky.ts` `daynight.ts` `storm.ts` `aircraft.ts` | `sky.ts` | `StormZone.tsx` `StormVeil.tsx` | `storm.module.css` | `_scene/lanes/sky/` `ui/sky/` `lab/sky/` |
| L4 spice (#6 #7 #8 #16) | `particles.ts` `spiceVision.ts` `eruption.ts` `sandName.ts` | `particles.ts` | `SpiceVisionControl.tsx` `SandHeading.tsx` `SandNameOverlay.tsx` | `spice.module.css` `sandtype.module.css` | `_scene/lanes/spice/` `ui/spice/` `lab/spice/` |
| L5 ride (#1 #13) | `ride.ts` | `sandReveal.ts` | `WorkRide.tsx` `SandImage.tsx` | `ride.module.css` | `_scene/lanes/ride/` `ui/ride/` `lab/ride/` |
| L6 score (#15) | `score.ts` | `audio.ts` | `SoundControl.tsx` | `sound.module.css` | `_scene/lanes/score/` `ui/score/` `lab/score/` |

Frozen (core, nobody edits): `_scene/DesertScene.ts`, `_scene/core/**`, `_scene/systems/index.ts`,
`_scene/systems/scrollPath.ts`, `_scene/systems/terrain.ts`, `_scene/terrain.ts`, `_scene/common.ts`, `_scene/bus.ts`,
`DesertPage.tsx`, `Scene.tsx`, `sceneData.ts`, `CopyEmail.tsx`, `fonts.ts`, `page.tsx`, `desert.module.css`, this file.
Lanes may import (read) any file, including other lanes' exports, but never edit them. `lab/<lane>/` routes are for
testing only: never link them from the page.

Kept-signature promises across lanes:
- L6 keeps `class DesertAudio { constructor(enabled: boolean); enabled: boolean; ensure(): void; setEnabled(on: boolean): void; thump(strength?: number): void; rumble(level: number, cutoff?: number): void; hiss(level: number): void; roar(strength?: number): void; dispose(): void }` (the orchestrator builds it; L1 calls the SFX). Measured: `new AudioContext()` inside `ensure()` blocks the main thread for about 185 ms (M1, headless Chromium), and today that lands on the "Call the worm" click as a visible hitch. Create the context on the first trusted gesture anywhere (`ctx.input.onGesture`: click, touchend, keydown) so the click that starts a sequence rarely pays it.
- L1 keeps `HeroControls` rendering `<HuntHint />` (L2) and `<SoundControl placement="hero" />` (L6), and keeps the `WormApi` below.
- L5 keeps `WorkRide` rendering `<SandHeading id="dd-work" …>` (L4).

## 3. System lifecycle

```ts
// _scene/core/types.ts
interface System {
  readonly name: string;                       // also your owner id for camera / time / fades
  init(ctx: Ctx): void | Promise<void>;        // a promise defers update() until it resolves
  update(f: Frame): void;
  lateUpdate?(f: Frame): void;                 // after the camera is resolved: billboards, screen projections
  resize?(w: number, h: number): void;         // drawing-buffer pixels (CSS size: ctx.canvas.clientWidth/Height)
  setQuality?(q: QualityBudget): void;         // tier changed: rebuild to the new budget
  dispose(): void;                             // remove meshes, dispose GPU resources, unsubscribe everything
}

interface Frame {                              // one shared object: never keep it between frames
  readonly dt: number;          // scaled, clamped seconds (simulation)
  readonly realDt: number;      // unscaled, clamped seconds (UI smoothing)
  readonly time: number;        // scaled scene seconds (= uTime)
  readonly realTime: number;
  readonly timeScale: number;
  readonly index: number;
  readonly scroll: ScrollState;
  readonly input: InputState;
  readonly quality: QualityBudget;
  readonly reduced: boolean;
}

interface Ctx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly canvas: HTMLCanvasElement;
  readonly camera: CameraDirector;
  readonly atmosphere: Atmosphere;
  readonly ground: GroundService;
  readonly post: PostChain;
  readonly events: Emitter<SceneEvents>;       // same object as `events` from _scene/bus.ts
  readonly bus: typeof bus;
  readonly scroll: ScrollModel;
  readonly input: InputService;
  readonly time: TimeService;
  readonly quality: QualityService;
  readonly dom: DomService;
  readonly sand: SandPool;
  readonly audio: DesertAudio;
  readonly view: ViewUniforms;                 // { uPxScale: { value: number }, uResolution: { value: Vector2 } }
  readonly api: ApiRegistry;                   // provide<K>(key, api) / get<K>(key): SystemApis[K] | undefined
  readonly reduced: boolean;
  requestFrame(): void;                        // reduced motion: one more static frame (ignored inside update)
}
```

Update order (`systems/index.ts`): tilt [L2] → sky [L3] → daynight [L3] → storm [L3] → aircraft [L3] →
scrollPath [core] → ride [L5] → swallow [L1] → cinematics [L1] → colossus [L1] → terrain [core] → footprints [L2] →
hunt [L2] → thumper [L1] → worm [L1] → curtain [L1] → finale [L1] → particles [L4] → spiceVision [L4] →
eruption [L4] → sandName [L4] → score [L6]. Init runs in the same order; read other systems' APIs lazily.

## 4. Coordinates and units

```
World: right-handed, +Y up, 1 unit ≈ 1 m. Static dune height: ctx.ground.height(x, z) (no stamps, no worm).
Camera: Euler "YXZ". yaw 0 looks down -Z, +yaw turns toward -X; +pitch looks up.
  forward(yaw) = (-sin yaw, 0, -cos yaw)      right(yaw) = (cos yaw, 0, -sin yaw)
Directions: dirFromAngles(azimuth, elevation) = (-sin az·cos el, sin el, -cos az·cos el)   // az in camera-yaw convention
  SUN_AZIMUTH = 31°; golden-hour sun elevation 6.5° hero, 8° experience, 6.5° work, 1.9° contact
  moons: (-30.5°, 9°) size 0.021 rad, (-27.5°, 12.5°) size 0.012 rad
Wind: uWind1 = normalize(0.94, 0.34) (XZ; shapes the dunes, never animate), particle wind uWindVel = (6, 0, 2) u/s
Terrain grid: centred (-10, -150), radius 2700, sinh-spaced. Camera far plane 6000, sky dome radius 4000.
Ground fields: uv = (xz - rect.xy) * rect.z, rect.z = 1 / size; U grows with +X, V with +Z.
  Height field follows the camera (centre 30% of size ahead, texel-snapped). Glow field: 1600 u square, 35% ahead.
Screen: f.input.ndc (-1..1, y up), f.input.parallax (-1..1, y down), client px in f.input.x/y.
Time: f.time scaled seconds = uniform uTime. Input timestamps: performance.now()/1000 (`clock()` from core/input).
```

## 5. Scroll zones

| Zone | Element (`[data-section]`) | Height (owner) | Anchor |
|---|---|---|---|
| `hero` | `section` in DesertPage | min 100svh (core) | `data-scene-stop="hero"` |
| `swallow` | `SwallowZone` div | 140svh: `cinema.module.css .swallowZone` (L1) | |
| `experience` | `section#experience` | content (core) | `#experience`, `data-scene-stop` |
| `stormA` | `StormZone which="A"` div | 140svh: `storm.module.css .zone` (L3) | |
| `work` | `section#work` > `WorkRide` track | min 700svh: `ride.module.css .track` (L5) | `#work`, `data-scene-stop` |
| `stormB` | `StormZone which="B"` div | 140svh (L3) | |
| `contact` | `section#contact` | min 100svh (core) | `#contact`, `data-scene-stop` |

```ts
type SectionName = "hero" | "swallow" | "experience" | "stormA" | "work" | "stormB" | "contact";
const SECTIONS: readonly SectionName[];        // top to bottom

interface SectionState {
  readonly name: SectionName; readonly el: HTMLElement | null;
  readonly top: number; readonly height: number;   // document px
  readonly progress: number; // 0 when the top edge crosses the viewport centre, 1 when the bottom edge does
  readonly pinned: number;   // sticky: 0 top reaches viewport top, 1 bottom reaches viewport bottom (use for scrubbing)
  readonly through: number;  // 0 top enters at the bottom, 1 bottom leaves at the top
  readonly visible: number;  // fraction of the viewport covered
  readonly active: boolean;  // the viewport centre is inside (exactly one zone)
}
interface ScrollState {
  readonly y: number; readonly vh: number; readonly maxY: number;
  readonly progress: number;           // whole page 0..1
  readonly velocity: number;           // px/s, + down
  readonly section: SectionName; readonly sectionProgress: number;
  readonly sections: Readonly<Record<SectionName, SectionState>>;
  readonly stage: number;              // original camera stage 0 hero..3 contact (eased; 0 under reduced motion)
  readonly stageTarget: number;
}
class ScrollModel implements ScrollState {
  measure(): void;                                          // after you change layout
  scrollYFor(name: SectionName, pinned: number): number;    // document y for window.scrollTo (map fly-to)
}
```
Zone change: `bus.section` (Channel) and the `sectionChange { name, prev }` event.

## 6. Services

### Camera (`core/camera.ts`)
```ts
const PRIORITY = { scroll: 0, ride: 10, mapFly: 20, cinematic: 30, swallow: 40 } as const;
type CameraPoseInput = { position: { x: number; y: number; z: number }; yaw: number; pitch: number; roll?: number; fov?: number /* deg, 0 = auto */ };
interface CameraRequestOptions { blend?: number /* s, default 1 */; cut?: boolean; parallax?: number /* 0..1, default 1 */ }
class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;      // read only: never write its transform
  readonly pose: CameraPose;                     // final pose this frame (after parallax, leans, shake)
  readonly base: CameraPose;                     // blended shot before parallax, leans, shake
  autoFov: number; aspect: number;               // auto fov: 60 portrait (<0.8), 52 squarish (<1.25), 45 wide
  request(id: string, pose: CameraPoseInput, priority: number, opts?: CameraRequestOptions): void; // EVERY frame while live
  release(id: string, opts?: { blend?: number; cut?: boolean }): void;  // not renewed before resolve = released
  has(id: string): boolean;
  readonly top: string | null;
  dropOwner(owner: string): void;                // ids `owner` and `owner:*`
  shake(amount: number): void;                   // impulse, decays ~1.7/s; 1 = big hit
  setShakeFloor(id: string, amount: number): void;
  look(id: string, target: THREE.Vector3, yawWeight: number, pitchWeight: number): void;  // 0, 0 removes
  setFovOffset(id: string, degrees: number): void;
  onCut(fn: (id: string) => void): () => void;
  onFov(fn: (fov: number) => void): () => void;
  forward(out: THREE.Vector3): THREE.Vector3;
}
```
Parallax applied by the director: `yaw -= par.x·1.6°·parallax`, `pitch -= par.y·0.9°·parallax`, where
`par` smooths `input.parallax + input.tilt` (clamped ±1.5). Not applied under reduced motion.

### Atmosphere (`core/atmosphere.ts`)
```ts
const SUN_AZIMUTH: number;
function dirFromAngles(azimuth: number, elevation: number, out?: THREE.Vector3): THREE.Vector3;
type Moon = { azimuth: number; elevation: number; size: number /* rad */; phase: number /* -1 sun-lit, else 0 new .5 full */; intensity: number };
class Atmosphere {
  readonly uniforms: AtmosphereUniforms;         // spread FIRST into every scene ShaderMaterial
  readonly glsl: string;                         // = SKY_GLSL
  readonly sun: { azimuth: number; elevation: number; color: THREE.Color; intensity: number; size: number /* rad */ };
  readonly sky: { zenith: THREE.Color; horizon: THREE.Color; glow: THREE.Color; belt: THREE.Color };  // mutate in place
  readonly fog: { color: THREE.Color; density: number; tint: number /* 0 sky-coloured fog .. 1 fog.color */ };
  readonly ambient: THREE.Color; readonly bounce: THREE.Color;
  exposure: number;                              // grade, before tone mapping
  stars: number;                                 // 0..1 (sky shader: reserved for L3)
  timeOfDay: number;                             // 0 golden, 1 noon, 2 dusk, 3 night (mirrored to bus.timeOfDay)
  trance: number;                                // spice vision 0..1, written by L4 (mirrored to bus.trance)
  spiceBoost: number;                            // motes flare after a breach (worm sets 1, particles decay)
  readonly moons: [Moon, Moon];
  readonly offsets: { sunAzimuth: number; sunElevation: number; haze: number };  // tilt (L2): added on top
  readonly sunLight: THREE.DirectionalLight; readonly skyLight: THREE.HemisphereLight;  // for built-in materials
  readonly sunDir: THREE.Vector3;                // after offsets (valid after commit)
  setGoldenHour(elevation: number): void;        // today's light for a sun elevation (radians)
  patch(material: THREE.Material): void;         // give MeshStandardMaterial etc. the scene's fog
}
// AtmosphereUniforms keys: uTime uSunDir uSunH uSunTan uSunCol uSunSize uSkyAmb uBounce uHorizon uZenith uGlow uBelt
//   uFogDensity uFogColor uFogTint uStars uMoon1 uMoon2 uMoonSize uMoonPhase uMoonLight uTimeOfDay uTrance
//   uWind1 uWind2 uWind3 uWindVel uSpiceBoost
```
Write properties during `update`; the orchestrator composes them in `commit()`. Later writers win: sky → daynight →
storm (registry order). Never set `scene.fog`.

GLSL (`_scene/common.ts`): `NOISE_GLSL` (`hash12 vnoise fbm2`), `SKY_GLSL` (`skyColor(dir) hazeColor(dir)
fogFactor(dist) skyFog(dir) hazeFog(dir)` + uniforms `uSunDir uSunCol uHorizon uZenith uGlow uBelt uFogDensity
uFogColor uFogTint uTrance uTimeOfDay`), `DUNE_GLSL` (`duneHeight(p, withShade, inout shade)`). Fog a solid at
distance `d` with `col = mix(col, skyFog(-V), fogFactor(d))` (`hazeFog` for things between the viewer and the sun).
JS: `duneHeight smoothstep clamp lerp smootherstep DEG rand perFrame(rate, dt)`.

### Time (`core/time.ts`)
```ts
class TimeService {
  readonly time: number; readonly dt: number; readonly realTime: number; readonly realDt: number; readonly frame: number;
  readonly timeScale: number;                    // base (?ff=) × every request
  setScale(id: string, scale: number): void;     // 0..4; 1 removes. Spice vision: setScale("spiceVision", 0.3)
  clearScale(id: string): void;
}
```

### Input (`core/input.ts`)
```ts
const DRAG_PX = 8; function clock(): number;     // performance.now()/1000
interface ClickInfo { x; y; ndcX; ndcY; time; button; dragged: boolean; touch: boolean; onCanvas: boolean }
interface InputState {
  x; y; ndc: Vector2; parallax: Vector2; inside; overCanvas; down; dragging; dragDistance;
  velocity: Vector2 /* px/s */; speed; lastMoveTime; moved; clicks: readonly ClickInfo[] /* this frame */;
  space: boolean /* Space held, not typing */; keys: ReadonlySet<string> /* KeyboardEvent.code */;
  touch; coarse; tilt: Vector2 /* -1..1 */; world: Vector3 /* pointer ray ∩ dunes */; worldValid: boolean;
}
class InputService implements InputState {
  onClick(fn: (c: ClickInfo) => void): () => void;     // synchronous, inside the gesture
  onGesture(fn: (e: Event) => void): () => void;       // every trusted click / touchend / keydown (audio, iOS permission)
  setTilt(x: number, y: number): void;                 // tilt system (L2)
  pick(clientX: number, clientY: number, out: THREE.Vector3): boolean;  // ray → static dunes
}
```
The thumper plants on `onCanvas && !dragged` clicks only, so drags are free for digging.

### Ground (`core/ground.ts`)
```ts
type StampKind = "footprint" | "dig" | "ridge" | "ring" | "shockwave" | "crater";
class GroundService {
  readonly height: (x: number, z: number) => number;            // static dunes (JS mirror of the shader)
  readonly features: {                                         // analytic worm-sequence shapes (L1 writes)
    uThump: { value: Vector4 /* x, z, last beat time, on */ };
    uSign: { value: Vector4 /* x, z, amplitude, 0 */ }; uSignDir: { value: Vector2 }; uSignFrom: { value: Vector2 };
    uMound: { value: Vector4 /* x, z, radius, height */ };
    uHole: { value: Vector4 /* x, z, radius, 0..1 */ }; uHole2: { value: Vector4 };
  };
  readonly uniforms: { uField; uFieldRect; uFieldTexel; uGlowMap; uGlowRect };  // + GROUND_GLSL to read the fields
  fillRate: number;                 // wind-fill speed multiplier (storms raise it); default 1
  glowIntensity: number;            // glow field on when > 0 (spice vision text)
  readonly texel: number;           // world units per height texel
  contains(x: number, z: number): boolean;
  worldToField(x: number, z: number, out: Vector2): Vector2;
  fieldToWorld(u: number, v: number, out: Vector2): Vector2;
  stamp(kind: StampKind, x: number, z: number, radius: number, strength?: number, angle?: number): boolean;
  //  peak height ≈ strength × radius × (footprint .17, dig .33, ridge .22, ring .08, shockwave .07, crater .9)
  //  angle: radians, +X toward +Z, along travel. false = outside the field or over q.maxStampsPerFrame
  clear(): void;
  addGlowDecal(o: { texture: Texture; x: number; z: number; width: number; depth: number; angle?: number; color?: ColorRepresentation; intensity?: number }): { set(o: Partial<…>): void; remove(): void };
}
const GROUND_GLSL: string;   // fieldAt(p).r height, .g churn; fieldSlope(p); glowAt(p)
```
The terrain already displaces by the field, shades its slope and churn, and adds `glowAt` as emissive. Terrain API
(`ctx.api.get("terrain")`): `{ colors: { sandA; sandB; sandPale; shadowTint }; setCenter(x: number, z: number): void }`.

### Post (`core/post.ts`)
```ts
type PostSlot = "scene" | "haze" | "storm" | "spiceVision" | "bloom" | "grade" | "letterbox-safe" | "grain";
// order as listed. scene: draw into the HDR scene target. haze..bloom: HDR (linear) full-screen passes.
// grade: built-in grade (exposure, sun glow, ACES, colour, vignette, sRGB) then LDR passes. letterbox-safe, grain: LDR.
interface PostPass {
  readonly id: string; readonly slot: PostSlot; order?: number; enabled: boolean;
  minLevel?: number;                       // runs only when quality.postLevel >= minLevel
  gate?(q: QualityBudget): boolean;
  render(renderer: WebGLRenderer, input: Texture | null, output: WebGLRenderTarget | null, f: Frame): void;
  setSize?(w: number, h: number): void; dispose?(): void;
}
class PostChain {
  readonly grade: { lift: Vector3; gain: Vector3; saturation: number; vignette: number; grain: number; shimmer: number; fade: number };
  readonly sceneTarget: WebGLRenderTarget;
  readonly depthTexture: DepthTexture;     // allocated on first read
  add(pass: PostPass): () => void;         // returns remove (disposes the pass)
  shaderPass(o: { id: string; slot: Exclude<PostSlot, "scene">; fragmentShader: string; uniforms?: Record<string, IUniform>;
                  order?: number; minLevel?: number; enabled?: boolean }): ShaderPass;   // then post.add(pass)
  requestBloom(id: string, strength: number, threshold?: number): void;  // real bloom, off by default; 0 removes
}
// shaderPass fragment shader declares: uniform sampler2D tInput; uniform vec2 uRes; uniform float uTime; varying vec2 vUv;
```
No passes and no bloom = the original two draws (scene, grade). A throwing pass is disabled alone.

### Quality (`core/quality.ts`)
```ts
type Tier = "low" | "medium" | "high" | "ultra";
const BUDGETS: Record<Tier, QualityBudget>;
const MAX_PIXELS: Record<Tier, number>;           // drawing-buffer pixel budget: low 160_000, others Infinity
function byTier<T>(q: QualityBudget, values: readonly [T, T, T, T]): T;
class QualityService {
  readonly budget: QualityBudget; readonly tier: Tier; readonly renderScale: number; readonly pixelRatio: number;
  readonly detected: Tier; readonly ceiling: Tier; readonly locked: boolean; readonly reason: string;
  onChange(fn: (q: QualityBudget, prev: QualityBudget, reason: "detect" | "watchdog" | "override") => void): () => void;
  onScale(fn: (scale: number) => void): () => void;
  set(tier: Tier, reason?: "detect" | "watchdog" | "override"): void;
  setViewport(cssW: number, cssH: number): void;  // orchestrator only (resize)
}
// pixelRatio = min(dpr, dprCap), lowered to fit MAX_PIXELS for the viewport, × renderScale
```
Read `f.quality` (or `ctx.quality.budget` in init) and rebuild in `setQuality(q)`. Tier: GPU renderer string, DPR,
cores, memory, coarse pointer and screen size pick the start (software → low, phones → medium, desktop GPUs → high,
top GPUs → ultra). Watchdog: after a 2.5 s warm-up, frames slower than 30 ms (EMA) for 1.5 s step the resolution down
×0.85 to `minScale`, then drop a tier; one step up after 10 s under 17.6 ms if it never dropped. Locked by `?q=`,
`?hq` and reduced motion. The page root carries `data-quality="<tier>"`; `bus.quality` mirrors it.

| budget | low | medium | high | ultra |
|---|---|---|---|---|
| dprCap / minScale | 0.75 / 0.7 | 1.5 / 0.55 | 2 / 0.55 | 2 / 0.6 |
| MAX_PIXELS (buffer, before renderScale) | 160 000 | none | none | none |
| msaa | 0 | 0 | 4 | 4 |
| terrainSegments / terrainDetail | 150 / 1 | 250 / 2 | 420 / 2 | 560 / 2 |
| sandCapacity / spiceMotes | 5000 / 500 | 9000 / 900 | 22000 / 2200 | 32000 / 3000 |
| particleScale (new emitters) | 0.3 | 0.42 | 1 | 1.25 |
| maxSandGrains (#8, #16) | 2500 | 6000 | 14000 | 24000 |
| gpuParticles (#7) | 16384 | 65536 | 147456 | 262144 |
| wormRings × wormSegments | 84 × 22 | 110 × 28 | 150 × 40 | 180 × 48 |
| groundFieldRes / groundFieldSize | 256 / 384 | 512 / 512 | 1024 / 640 | 1024 / 768 |
| glowFieldRes | 512 | 1024 | 1024 | 2048 |
| bloom / bloomScale / bloomLevels | no / .25 / 3 | yes / .25 / 4 | yes / .5 / 5 | yes / .5 / 6 |
| postLevel | 0 | 1 | 2 | 3 |
| shimmer / shadows | no / no | yes / no | yes / yes | yes / yes |
| maxStampsPerFrame | 48 | 96 | 192 | 256 |
| audioVoices | 6 | 10 | 16 | 24 |

`medium` reproduces the original mobile build and `high` the original desktop build.

Shader warm-up: two frames after start, after every tier change and when an async system becomes ready, the
orchestrator compiles every material in `ctx.scene` against the post chain's scene target, hidden objects included,
and runs the programs' first-use checks 30 frames later. So create meshes in `init` (or `setQuality`) and hide them
(`visible = false`); a material first created mid-sequence compiles on the frame it first draws. Objects outside
`ctx.scene` (your own scenes, post passes) are not covered.

### DOM (`core/dom.ts`)
```ts
class DomService {
  readonly root: HTMLElement | null; readonly canvas: HTMLCanvasElement;
  readonly projects: readonly ProjectInfo[];      // featured first in page order, then the rest
  section(name: SectionName): HTMLElement | null;
  query<T extends Element = HTMLElement>(selector: string): T | null;   // inside the page root
  queryAll<T extends Element = HTMLElement>(selector: string): T[];
  avoidRects(): DOMRect[];                         // [data-scene-avoid] (layout read: not per frame)
  texture(url: string, onLoad?: (t: Texture) => void): Texture;   // same-origin, sRGB, cached, ref-counted
  release(url: string): void;
  setFade(owner: string, section: SectionName, opacity: number): void;  // product over owners; 0 also hides
}
interface ProjectInfo { slug; name; tagline; summary; year; kind; category; featured: boolean; stack: string[];
  outcomes: { value: string; label: string }[]; image: { src; width; height; alt } | null; href /* /work/<slug> */;
  live: string | null; repo: string | null }
```
Markers: `[data-section]`, `[data-scene-stop]`, `[data-scene-avoid]`, `h1#dd-name[data-sand-name]`,
`h2[data-sand-heading]` (`#dd-exp`, `#dd-work`, `#dd-contact`).

### Sand pool (`core/sandPool.ts`)
```ts
const SAND_KIND = { grain: 0, dust: 1, clump: 2 } as const;
class SandPool {   // ring buffer shared by every system; capacity = q.sandCapacity
  readonly points: THREE.Points; readonly capacity: number;
  emit(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number,
       life: number, size: number, kind: number, drag: number, alpha?: number): void;   // t = launch time (f.time)
}
```
Point sprites size with `ctx.view.uPxScale` (share the uniform object).

## 7. System APIs (`ctx.api.get(key)`, may be undefined)

```ts
// scrollPath [core]
interface ScrollPathApi {
  readonly keys: readonly { pos: Vector3; yaw: number; pitch: number }[];   // hero, experience, work, contact
  readonly baseYaw: number;                                                  // scroll shot yaw before drift
  readonly pose: { readonly position: Vector3; readonly yaw: number; readonly pitch: number };
}
// thumper [L1]
interface ThumperApi { readonly planted: boolean; readonly position: Vector3; readonly period: number; readonly lastThump: number;
  place(x: number, y: number, z: number): void; hide(): void }
// worm [L1]: the worm handle
type WormPhase = "idle" | "thumping" | "sign" | "erupting" | "settling";
type EruptSource = "thumper" | "hunt" | "finale" | "swallow" | "other";
interface EruptOptions { finale?: boolean; yaw?: number; mirror?: boolean; source?: EruptSource }
interface WormApi {
  readonly phase: WormPhase; readonly phaseTime: number; readonly busy: boolean;
  readonly emerged: boolean; readonly finale: boolean; readonly source: EruptSource;
  readonly breach: Vector3; readonly dive: Vector3;
  readonly worm: Worm;        // body: spine Float32Array (NR×3), ringRadius, pos, nrm, NR, NA, headU, run; replaced on quality change
  readonly run: WormRun | null;
  headPosition(out: Vector3): boolean;     // false when no run
  signPosition(out: Vector3): boolean;     // ridge head during "sign"
  plantAt(x: number, z: number): boolean;  // thumper → sign → breach
  eruptAt(x: number, z: number, opts?: EruptOptions): boolean;   // breach now
}
// terrain [core]: see Ground
```
The worm system erupts on `huntCaught { x, z }` (source "hunt") when idle.

## 8. Events (`ctx.events` / `events` from `_scene/bus.ts`)

```ts
class Emitter<E> { on<K>(type: K, fn: (p: E[K]) => void): () => void; once<K>(…): () => void;
  onAny(fn: <K>(type: K, p: E[K]) => void): () => void; emit<K>(type: K, ...payload): void }
```

| Event | Payload | Emitted by | Typical listeners |
|---|---|---|---|
| `thump` | `{ x, z, strength }` | thumper [L1] | score, hunt |
| `wormSignStart` | `{ x, z, toX, toZ }` | worm [L1] | cinematics (letterbox in), score |
| `wormSignNear` | `{ x, z }` | worm [L1] | cinematics, score |
| `erupt` | `{ x, y, z, radius, finale, source }` | worm [L1] (body breaks the surface) | cinematics, score, sandName |
| `dive` | `{ x, y, z, finale }` | worm [L1] | score |
| `wormGone` | `{ finale }` | worm [L1] (run over, settling) | cinematics (letterbox out), score |
| `huntStart` / `huntLost` | `{ x, z }` | hunt [L2] | score, cinematics |
| `huntCaught` | `{ x, z }` | hunt [L2] | **worm erupts there**, cinematics (short variant) |
| `swallowStart` / `swallowEnd` | — | swallow [L1] | score |
| `stormStart` / `stormEnd` | `{ which: "A" \| "B" }` | storm [L3] | score |
| `stormLightning` | `{ intensity }` | storm [L3] | score |
| `aircraftPass` | — | aircraft [L3] | score |
| `colossusPass` | — | colossus [L1] | score |
| `rideEnter` / `rideExit` | — | ride [L5] | score |
| `rideProject` | `{ slug, index }` | ride [L5] | WorkRide UI, score |
| `mapFlyTo` | `{ slug, index }` | WorkRide map UI [L5] | ride, score |
| `spiceVisionOn` / `spiceVisionOff` | — | spiceVision [L4] | score, ride |
| `eruptionStart` | — | eruption [L4] | score |
| `gust` | `{ strength }` | particles [L4] | score |
| `sectionChange` | `{ name, prev }` | scroll model [core] | anyone |
| `qualityChange` | `{ tier, prev, reason }` | orchestrator [core] | anyone |

Payload-less events: `events.emit("swallowStart")`. A listener that throws is removed and logged; unsubscribe in dispose.

## 9. Channels (`bus` from `_scene/bus.ts`)

```ts
class Channel<T> { value: T; set(v: T): void; get(): T; subscribe(fn: (v: T) => void): () => void }
function useChannel<T>(ch: Channel<T>, server: T): T;   // React (useSyncExternalStore)
```

| Channel | Type | Written by | Read by |
|---|---|---|---|
| `bus.phase` | `WormPhase` | worm [L1] | HeroControls, TitleFade, anyone |
| `bus.mode` | `"loading" \| "webgl" \| "static" \| "fallback"` | orchestrator / Scene | all UI (hide 3D-only controls unless "webgl") |
| `bus.sound` | `boolean` | SoundControl [L6] | orchestrator → `audio.setEnabled`, score |
| `bus.call` | `number` (press counter) | HeroControls [L1] | thumper [L1] |
| `bus.section` | `SectionName` | scroll model | anyone |
| `bus.quality` | `Tier` | orchestrator | anyone |
| `bus.timeOfDay` | `number` (0..3, 0.01 steps) | atmosphere.commit (from `atmosphere.timeOfDay`, L3) | UI, score |
| `bus.caption` | `string` ("" clears) | cinematics [L1] | Captions (aria-live) |
| `bus.letterbox` | `boolean` | cinematics [L1] | Letterbox |
| `bus.trance` | `number` 0..1 | atmosphere.commit (from `atmosphere.trance`, L4) | ride outcomes [L5], sky [L3], score [L6] |
| `bus.spiceHold` | `boolean` | SpiceVisionControl [L4] | spiceVision [L4] |
| `bus.rideIndex` | `number` (-1 outside) | ride [L5] | WorkRide |
| `bus.rideProgress` | `number` 0..1 | ride [L5] | WorkRide map |
| `bus.rideList` | `boolean` | WorkRide [L5] | ride [L5] |
| `bus.storm` | `number` 0..1 | storm [L3] | StormVeil |

Values that change every frame (`trance`, `rideProgress`, `storm`): read with `subscribe` and apply imperatively, not
through `useChannel`, so React does not re-render every frame.

## 10. Mounting UI

All stubs are already rendered at their final places in `DesertPage.tsx`; replace their bodies (or re-export from
`ui/<lane>/`), keep the default export and props:

```
<div data-variation="desert" data-quality>         root (.root)
  <Scene data />                                   fixed canvas, z 0                       [core]
  <SandNameOverlay />                              fixed overlay (spice.module.css, z 2)    [L4]
  <StormVeil />                                    fixed overlay (storm.module.css, z 4)    [L3]
  <Letterbox />                                    fixed bars (cinema.module.css, z 6)      [L1]
  <div .content>                                   z 1, pointer-events: none (sections re-enable)
    <section data-section="hero">  TitleFade > h1#dd-name[data-sand-name] … <HeroControls> (<HuntHint/> [L2], <SoundControl placement="hero"/> [L6])
    <SwallowZone />                                data-section="swallow"                   [L1]
    <section id="experience" data-section="experience"> <SandHeading id="dd-exp"/> [L4] …
    <StormZone which="A" />                        data-section="stormA"                    [L3]
    <section id="work" data-section="work"> <WorkRide projects lede /> (track + sticky; <SandHeading id="dd-work"/>, <SandImage/>) [L5]
    <StormZone which="B" />                        data-section="stormB"                    [L3]
    <section id="contact" data-section="contact"> <SandHeading id="dd-contact"/> [L4] …
  <Captions />                                     fixed, aria-live (cinema.module.css, z 7) [L1]
  <SpiceVisionControl />                           fixed (spice.module.css, z 8)            [L4]
  <SoundControl placement="dock" />                fixed (sound.module.css, z 8)            [L6]
```

```ts
// props that must not change (DesertPage passes them)
SandHeading: { id: string; className?: string; children: ReactNode }
StormZone:   { which: "A" | "B" }
WorkRide:    { projects: ProjectInfo[]; lede: string }
SoundControl:{ placement: "hero" | "dock" }
SwallowZone, Letterbox, Captions, StormVeil, SpiceVisionControl, SandNameOverlay, HuntHint, HeroControls: no props
```
Zone elements keep `data-section`; scroll-zone heights live in the lane CSS modules listed in section 5. The review
switcher sits bottom-left: keep fixed UI away from it. Client components: `"use client"`, no setState inside effects
(defer with rAF), no `ref.current` during render, no `Math.random`/`Date.now` during render.

## 11. Extending (in your own files only)

```ts
// a cross-lane API, from _scene/lanes/<lane>/x.ts
declare module "../../core/types" { interface SystemApis { myThing: MyThingApi } }
ctx.api.provide("myThing", api);

// a new event
declare module "../../bus" { interface SceneEvents { myEvent: { x: number } } }

// a lane-local channel: export it from your own file
export const myChannel = new Channel<number>(0);
```
Rules: ids for camera, time scales and fades are your system name or `name:sub`. Never write the THREE camera, never
set `scene.fog`, restore any render target you bind (`renderer.getRenderTarget()` before, set it back after). No
per-frame allocations in hot paths; read the budget, emit with `byTier`/`particleScale`. Dispose everything you
create, and unsubscribe every `on`/`subscribe`/`onClick`/`onGesture`. Assets: literal `"/work/<file>.webp"` or
`"/variations/desert/<file>"` paths or `project.image.src`; no remote URLs, no workers from URLs, no WebAssembly.

Debug params: `?q=low|medium|high|ultra` (lock a tier), `?debug=quality` (log tier decisions), `?ff=2..12`
(fast-forward scene time), `?hq` (lock the detected tier). Lanes may add `?debug=<lane>` in their own files.
