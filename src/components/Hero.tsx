"use client";

import { useEffect, useRef } from "react";
import { site, statement } from "@/content/site";
import styles from "./Hero.module.css";

const WORD = "LUMISTRO";

export default function Hero() {
  const rootRef = useRef<HTMLElement>(null);
  const lettersRef = useRef<HTMLSpanElement[]>([]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches;
    let frame = 0;
    let lx = 0.52;
    let ly = 0.38;
    let tx = lx;
    let ty = ly;
    const offsets = lettersRef.current.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));

    const setLamp = (x: number, y: number) => {
      tx = x;
      ty = y;
    };

    const onPointer = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      setLamp((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    };

    const tick = () => {
      lx += (tx - lx) * 0.12;
      ly += (ty - ly) * 0.12;
      root.style.setProperty("--lx", `${lx * 100}%`);
      root.style.setProperty("--ly", `${ly * 100}%`);

      if (!reduce) {
        lettersRef.current.forEach((letter, i) => {
          if (!letter) return;
          const box = letter.getBoundingClientRect();
          const rootBox = root.getBoundingClientRect();
          const cx = (box.left + box.right) / 2 - rootBox.left;
          const cy = (box.top + box.bottom) / 2 - rootBox.top;
          const dx = lx * rootBox.width - cx;
          const dy = ly * rootBox.height - cy;
          const dist = Math.hypot(dx, dy) || 1;
          const pull = Math.max(0, 1 - dist / 280);
          const state = offsets[i];
          state.vx += dx * 0.012 * pull - state.x * 0.14;
          state.vy += dy * 0.012 * pull - state.y * 0.14;
          state.vx *= 0.78;
          state.vy *= 0.78;
          state.x += state.vx;
          state.y += state.vy;
          letter.style.transform = `translate3d(${state.x}px, ${state.y}px, 0)`;
        });
      }

      frame = requestAnimationFrame(tick);
    };

    root.addEventListener("pointermove", onPointer, { passive: true });
    root.addEventListener("pointerdown", onPointer, { passive: true });
    if (!fine) setLamp(0.5, 0.34);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("pointermove", onPointer);
      root.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  return (
    <section id="top" ref={rootRef} className={styles.hero}>
      <div className={styles.lamp} aria-hidden="true" />
      <div className={styles.grid} aria-hidden="true" />

      <div className={`shell ${styles.inner}`}>
        <div className={styles.meta}>
          <span className="label">Lumistro · Lagos</span>
          <span className="label">Rev {site.revision}</span>
        </div>

        <p className={styles.kicker}>
          {site.name}
          <span aria-hidden="true"> · </span>
          {site.role}
        </p>

        <h1 className={styles.word} aria-label="Lumistro">
          {WORD.split("").map((letter, i) => (
            <span
              key={`${letter}-${i}`}
              className={styles.letter}
              ref={(node) => {
                if (node) lettersRef.current[i] = node;
              }}
            >
              {letter}
            </span>
          ))}
        </h1>

        <div className={styles.foot}>
          <p className={`serif ${styles.headline}`}>{statement.headline}</p>
          <div className={styles.aside}>
            <p className={styles.lede}>
            Full-stack and mobile app developer in Lagos. Web and mobile products, plus the APIs, data and payments underneath them.
          </p>
            <p className={styles.place}>
              {site.location}
              <span aria-hidden="true"> · </span>
              {site.workMode}
            </p>
            <div className={styles.actions}>
              <a href="#bench" className={styles.primary}>
                Open the bench
              </a>
              <a href="#work" className={styles.secondary}>
                See the work
              </a>
            </div>
            <p className={styles.hint}>Move the lamp. The type leans toward the light.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
