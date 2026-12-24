"use client";

import { useEffect, useRef } from "react";
import { bus, type SceneMode } from "../../_scene/bus";
import styles from "../../storm.module.css";

const ZONES = ["stormA", "stormB"] as const;

/** The storm's strength across a zone's enter-to-leave progress, matching the scene's crossfade (storm.ts). */
function bell(through: number) {
  const s = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return s(0.2, 0.4, through) * (1 - s(0.6, 0.8, through));
}

/**
 * The storm's DOM layer (#10): grain, grit streaks and a dusty vignette over the page while a storm is on.
 * With WebGL it follows bus.storm (written by the storm system). Without WebGL it is the storm: it reads the storm
 * zones' scroll positions itself and lays a warm dust veil over the painted desert. Applied imperatively through a
 * CSS variable, so React never re-renders on scroll. Reduced motion: the same veil, nothing moves.
 */
export default function StormVeil() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = -1;
    let raf = 0;
    let own = false;

    const apply = (v: number) => {
      const q = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
      if (q === last) return;
      last = q;
      el.style.setProperty("--storm", String(q));
      el.dataset.on = q > 0.005 ? "true" : "false";
    };

    const measure = () => {
      raf = 0;
      const vh = window.innerHeight || 1;
      let v = 0;
      for (const name of ZONES) {
        const z = document.querySelector<HTMLElement>(`[data-section="${name}"]`);
        if (!z) continue;
        const r = z.getBoundingClientRect();
        v = Math.max(v, bell(Math.min(1, Math.max(0, (vh - r.top) / (r.height + vh)))));
      }
      apply(v);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };

    const setMode = (m: SceneMode) => {
      const next = m === "fallback";
      el.dataset.mode = next ? "css" : "scene";
      if (next === own) return;
      own = next;
      if (own) {
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        onScroll();
      } else {
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onScroll);
        apply(m === "loading" ? 0 : bus.storm.value);
      }
    };

    const offStorm = bus.storm.subscribe((v) => {
      if (!own) apply(v);
    });
    const offMode = bus.mode.subscribe(setMode);
    setMode(bus.mode.value);
    if (!own) apply(bus.mode.value === "loading" ? 0 : bus.storm.value);

    return () => {
      offStorm();
      offMode();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className={styles.veil} data-on="false" data-mode="scene" aria-hidden="true">
      <div className={styles.dust} />
      <div className={styles.streaks} />
      <div className={styles.grain} />
    </div>
  );
}
