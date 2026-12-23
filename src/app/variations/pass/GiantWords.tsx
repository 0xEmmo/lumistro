"use client";

import { useEffect, useRef } from "react";
import styles from "./pass.module.css";

const LINES = ["Full-stack", "Mobile", "Developer"];

/**
 * The poster words behind the badge. Each letter sits in a box locked to its resting width,
 * so it can thin out and widen near the pointer without pushing its neighbours around.
 */
export default function GiantWords() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const letters = Array.from(root.querySelectorAll<HTMLSpanElement>("[data-letter]"));
    const amount = new Float32Array(letters.length);
    let centers: { x: number; y: number }[] = [];
    let pointerX = -1e5;
    let pointerY = -1e5;
    let raf = 0;
    let last = 0;
    let measured = false;

    const measure = () => {
      for (const letter of letters) {
        letter.style.width = "";
        letter.style.fontVariationSettings = "";
        letter.style.removeProperty("--a");
      }
      amount.fill(0);
      const box = root.getBoundingClientRect();
      const rects = letters.map((letter) => letter.getBoundingClientRect());
      letters.forEach((letter, i) => {
        letter.style.width = `${rects[i].width}px`;
      });
      centers = rects.map((r) => ({ x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 }));
      measured = true;
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (!measured) return;
      const ease = 1 - Math.exp(-12 * dt);
      const box = root.getBoundingClientRect();
      const x = pointerX - box.left;
      const y = pointerY - box.top;
      const radius = Math.max(150, box.width * 0.15);
      let settling = false;
      for (let i = 0; i < letters.length; i++) {
        const c = centers[i];
        const d = Math.hypot(c.x - x, (c.y - y) * 0.85);
        const target = d < radius ? Math.pow(1 - d / radius, 1.5) : 0;
        const prev = amount[i];
        const next = prev + (target - prev) * ease;
        if (Math.abs(next - prev) < 0.0008 && Math.abs(target - next) < 0.002) continue;
        settling = true;
        amount[i] = next;
        const style = letters[i].style;
        if (next < 0.004) {
          style.fontVariationSettings = "";
          style.removeProperty("--a");
        } else {
          style.fontVariationSettings = `"wght" ${Math.round(900 - 680 * next)}, "wdth" ${Math.round(62 + 38 * next)}`;
          style.setProperty("--a", next.toFixed(3));
        }
      }
      if (settling) raf = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onPointer = (event: PointerEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      wake();
    };
    const onLeave = () => {
      pointerX = -1e5;
      pointerY = -1e5;
      wake();
    };

    let cancelled = false;
    document.fonts.ready.then(() => {
      if (!cancelled) measure();
    });
    const resize = new ResizeObserver(() => measure());
    resize.observe(root);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={ref} className={styles.giant} aria-hidden="true">
      {LINES.map((line) => (
        <span key={line} className={styles.giantLine}>
          {Array.from(line).map((char, i) => (
            <span key={i} data-letter="" className={styles.giantLetter}>
              {char}
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}
