import { useSyncExternalStore } from "react";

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

/** Signals with no payload worth comparing (a button press) bump a counter. */
export const bus = {
  phase: new Channel<WormPhase>("idle"),
  mode: new Channel<SceneMode>("loading"),
  sound: new Channel<boolean>(true),
  call: new Channel<number>(0),
};

export function useChannel<T>(ch: Channel<T>, server: T) {
  return useSyncExternalStore(ch.subscribe, ch.get, () => server);
}
