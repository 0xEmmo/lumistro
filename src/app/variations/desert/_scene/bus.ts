import { useSyncExternalStore } from "react";
import type { SectionName, Tier } from "./core/types";

export type WormPhase = "idle" | "thumping" | "sign" | "erupting" | "settling";
export type SceneMode = "loading" | "webgl" | "static" | "fallback";

/** A tiny observable value shared between the scene and the React controls. */
export class Channel<T> {
  private listeners = new Set<(v: T) => void>();
  constructor(public value: T) {}
  set = (v: T) => {
    if (Object.is(v, this.value)) return;
    this.value = v;
    this.listeners.forEach((l) => l(v));
  };
  subscribe = (l: (v: T) => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  get = () => this.value;
}

/* ---------------------------------------------------------------- events */

export type EruptSource = "thumper" | "hunt" | "finale" | "swallow" | "other";

/**
 * One-shot scene events: fire-and-forget notifications for the score, captions and other lanes.
 * A lane that needs a new event augments this interface from its own file:
 *   declare module "../bus" { interface SceneEvents { myEvent: { x: number } } }
 * Payload-less events use `void` and are emitted with no argument.
 */
export interface SceneEvents {
  /** A thumper beat. */
  thump: { x: number; z: number; strength: number };
  /** A worm-sign ridge starts running in from (x, z) toward (toX, toZ). */
  wormSignStart: { x: number; z: number; toX: number; toZ: number };
  /** The ridge is close to its target (about three quarters of the way). */
  wormSignNear: { x: number; z: number };
  /** The worm breaks the surface. */
  erupt: { x: number; y: number; z: number; radius: number; finale: boolean; source: EruptSource };
  /** The worm dives back under at the end of its arc. */
  dive: { x: number; y: number; z: number; finale: boolean };
  /** The whole body is under again and the sand is settling. */
  wormGone: { finale: boolean };
  huntStart: { x: number; z: number };
  huntLost: { x: number; z: number };
  /** The hunting worm reached the pointer: the worm system erupts at (x, z). */
  huntCaught: { x: number; z: number };
  swallowStart: void;
  swallowEnd: void;
  stormStart: { which: "A" | "B" };
  stormEnd: { which: "A" | "B" };
  /** A lightning flash inside a storm, intensity 0..1. */
  stormLightning: { intensity: number };
  aircraftPass: void;
  colossusPass: void;
  rideEnter: void;
  rideProject: { slug: string; index: number };
  rideExit: void;
  /** A map site was clicked: the ride flies to that project. */
  mapFlyTo: { slug: string; index: number };
  spiceVisionOn: void;
  spiceVisionOff: void;
  eruptionStart: void;
  /** A wind gust skated sand across the dunes, strength 0..1. */
  gust: { strength: number };
  sectionChange: { name: SectionName; prev: SectionName };
  qualityChange: { tier: Tier; prev: Tier; reason: "detect" | "watchdog" | "override" };
}

type Args<T> = [T] extends [void] ? [] : [payload: T];
type Listener = (payload: never) => void;
type AnyListener<E> = <K extends keyof E>(type: K, payload: E[K]) => void;

/** Typed fire-and-forget emitter. A listener that throws is logged once and removed; the others still run. */
export class Emitter<E> {
  private map = new Map<keyof E, Set<Listener>>();
  private any = new Set<AnyListener<E>>();

  on<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    const l = fn as Listener;
    set.add(l);
    return () => {
      set.delete(l);
    };
  }

  once<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  /** Every event, for the score and debugging. */
  onAny(fn: AnyListener<E>): () => void {
    this.any.add(fn);
    return () => {
      this.any.delete(fn);
    };
  }

  emit<K extends keyof E>(type: K, ...args: Args<E[K]>): void {
    const payload = args[0] as E[K];
    const set = this.map.get(type);
    if (set) {
      for (const l of Array.from(set)) {
        try {
          (l as (p: E[K]) => void)(payload);
        } catch (err) {
          set.delete(l);
          console.error(`[desert] a "${String(type)}" listener threw and was removed`, err);
        }
      }
    }
    for (const l of Array.from(this.any)) {
      try {
        l(type, payload);
      } catch (err) {
        this.any.delete(l);
        console.error("[desert] an onAny listener threw and was removed", err);
      }
    }
  }

  clear() {
    this.map.clear();
    this.any.clear();
  }
}

export const events = new Emitter<SceneEvents>();

/* -------------------------------------------------------------- channels */

/**
 * Observable values shared between the scene and the DOM. Signals with no payload worth comparing (a button press)
 * bump a counter. Values that change every frame (trance, rideProgress, storm) should be read with subscribe() and
 * applied imperatively, not through useChannel, to avoid re-rendering React every frame.
 */
export const bus = {
  /** The thumper/worm attack phase (worm system). */
  phase: new Channel<WormPhase>("idle"),
  mode: new Channel<SceneMode>("loading"),
  /** Sound on/off (SoundControl ↔ audio). */
  sound: new Channel<boolean>(true),
  /** "Call the worm" presses. */
  call: new Channel<number>(0),
  /** The scroll zone under the viewport centre. */
  section: new Channel<SectionName>("hero"),
  /** The active quality tier. */
  quality: new Channel<Tier>("high"),
  /** Atmosphere time of day, 0 golden hour, 1 noon, 2 dusk, 3 night (rounded to 0.01). */
  timeOfDay: new Channel<number>(0),
  /** Film caption line; also the aria-live status (Captions.tsx). Empty string clears it. */
  caption: new Channel<string>(""),
  /** Cinema bars (Letterbox.tsx). */
  letterbox: new Channel<boolean>(false),
  /** Spice vision amount 0..1 (written by the spice vision system, mirrored from atmosphere.trance). */
  trance: new Channel<number>(0),
  /** The on-screen spice vision control is held (SpiceVisionControl → spice vision system). */
  spiceHold: new Channel<boolean>(false),
  /** Index into the scene's project list of the monolith being passed, -1 outside the ride. */
  rideIndex: new Channel<number>(-1),
  /** Ride progress 0..1 along the route (every frame while riding). */
  rideProgress: new Channel<number>(0),
  /** The work zone shows the plain list instead of the ride. */
  rideList: new Channel<boolean>(false),
  /** Storm intensity 0..1 (storm system → StormVeil). */
  storm: new Channel<number>(0),
};

export function useChannel<T>(ch: Channel<T>, server: T) {
  return useSyncExternalStore(ch.subscribe, ch.get, () => server);
}
