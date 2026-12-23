"use client";

import { type ReactNode, useEffect, useRef } from "react";
import styles from "./pass.module.css";

/** A glossy laminate: it tilts a few degrees towards the pointer and catches the light. */
export default function Laminate({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let tx = 0.5;
    let ty = 0.3;
    let cx = 0.5;
    let cy = 0.3;
    let glare = 0;
    let glareTarget = 0;

    let last = 0;
    const loop = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const ease = 1 - Math.exp(-8 * dt);
      cx += (tx - cx) * ease;
      cy += (ty - cy) * ease;
      glare += (glareTarget - glare) * ease;
      el.style.setProperty("--mx", cx.toFixed(3));
      el.style.setProperty("--my", cy.toFixed(3));
      el.style.setProperty("--glare", glare.toFixed(3));
      if (!reduced) {
        el.style.setProperty("--rx", `${((0.5 - cy) * 4).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${((cx - 0.5) * 5).toFixed(2)}deg`);
      }
      if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001 || Math.abs(glareTarget - glare) > 0.004) {
        raf = requestAnimationFrame(loop);
      }
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const onMove = (event: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = (event.clientX - r.left) / r.width;
      ty = (event.clientY - r.top) / r.height;
      glareTarget = 1;
      wake();
    };
    const onLeave = () => {
      tx = 0.5;
      ty = 0.3;
      glareTarget = 0;
      wake();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={ref} className={styles.laminate}>
      {children}
      <span className={styles.glare} aria-hidden="true" />
    </div>
  );
}
