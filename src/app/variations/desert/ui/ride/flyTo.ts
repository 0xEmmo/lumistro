import { events } from "../../_scene/bus";
import { rideFly } from "../../_scene/lanes/ride/rideBus";

/*
 * Jumping along the ride from the map or the prev/next buttons: the page scroll is tweened to the stop's place in
 * the work zone, so the scroll position, the panel and the ride all agree. The scene hears rideFly and mapFlyTo and
 * lifts the camera into an aerial run for the jump. Any wheel, touch or key from the visitor cancels the tween.
 */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let raf = 0;
let stopListening: (() => void) | null = null;

/** Document Y that puts the work zone at `progress` of its pinned run. */
export function workScrollY(track: HTMLElement, progress: number) {
  const zone = track.closest<HTMLElement>('[data-section="work"]') ?? track;
  const r = zone.getBoundingClientRect();
  const top = r.top + window.scrollY;
  return top + Math.max(0, r.height - window.innerHeight) * clamp01(progress);
}

/** Current pinned progress of the work zone, from the DOM. */
export function workProgress(track: HTMLElement) {
  const zone = track.closest<HTMLElement>('[data-section="work"]') ?? track;
  const r = zone.getBoundingClientRect();
  return clamp01(-r.top / Math.max(1, r.height - window.innerHeight));
}

export function cancelFly() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  stopListening?.();
  stopListening = null;
  if (rideFly.value >= 0) rideFly.set(-1);
}

/**
 * Scroll to a stop. `stop` is the ride stop index (also the project index for featured stops); `slug` names it for
 * listeners. With reduced motion the jump is instant.
 */
export function flyTo(track: HTMLElement, stop: number, progress: number, slug: string, reduced: boolean) {
  cancelFly();
  const target = workScrollY(track, progress);
  const from = window.scrollY;
  const dist = Math.abs(target - from);
  if (reduced || dist < 4) {
    window.scrollTo({ top: target, behavior: "instant" });
    return;
  }
  const vh = Math.max(1, window.innerHeight);
  const dur = Math.min(2.8, Math.max(1.1, 0.9 + (dist / vh) * 0.16)) * 1000;
  rideFly.set(stop);
  events.emit("mapFlyTo", { slug, index: stop });
  const t0 = performance.now();
  const onUser = () => cancelFly();
  const onKey = (e: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "Spacebar"].includes(e.key)) cancelFly();
  };
  window.addEventListener("wheel", onUser, { passive: true });
  window.addEventListener("touchstart", onUser, { passive: true });
  window.addEventListener("keydown", onKey);
  stopListening = () => {
    window.removeEventListener("wheel", onUser);
    window.removeEventListener("touchstart", onUser);
    window.removeEventListener("keydown", onKey);
  };
  const tick = (now: number) => {
    const t = Math.min(1, (now - t0) / dur);
    // Re-aim every frame in case the layout settled meanwhile.
    const to = workScrollY(track, progress);
    window.scrollTo({ top: from + (to - from) * ease(t), behavior: "instant" });
    if (t < 1) raf = requestAnimationFrame(tick);
    else {
      raf = 0;
      stopListening?.();
      stopListening = null;
      rideFly.set(-1);
    }
  };
  raf = requestAnimationFrame(tick);
}
