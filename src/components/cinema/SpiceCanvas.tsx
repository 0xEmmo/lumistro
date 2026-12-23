"use client";

import { useEffect, useRef } from "react";
import styles from "./cinema.module.css";

type Particle = {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  a: number;
  hue: number;
};

export default function SpiceCanvas({ burst }: { burst: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const burstRef = useRef(burst);

  useEffect(() => {
    burstRef.current = burst;
  }, [burst]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const cap = mobile ? 40 : 90;
    const pointer = { x: 0.5, y: 0.5, vx: 0, vy: 0, px: 0.5, py: 0.5 };
    let particles: Particle[] = [];
    let raf = 0;
    let running = true;
    let lastBurst = burstRef.current;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawn = (count: number, explode = false) => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: explode ? w * (0.35 + Math.random() * 0.3) : Math.random() * w,
          y: explode ? h * (0.45 + Math.random() * 0.25) : Math.random() * h,
          r: explode ? 1.1 + Math.random() * 2.2 : 0.6 + Math.random() * 1.6,
          vx: (Math.random() - 0.5) * (explode ? 1.8 : 0.25),
          vy: explode ? -0.6 - Math.random() * 1.6 : -0.15 - Math.random() * 0.35,
          a: 0.18 + Math.random() * 0.55,
          hue: Math.random() > 0.45 ? 28 : 40,
        });
      }
      if (particles.length > cap + 50) particles = particles.slice(-(cap + 50));
    };

    const onPointer = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      pointer.vx = x - pointer.px;
      pointer.vy = y - pointer.py;
      pointer.px = x;
      pointer.py = y;
      pointer.x = x;
      pointer.y = y;
    };

    const onVis = () => {
      running = document.visibilityState === "visible";
      if (running) loop();
    };

    const loop = () => {
      if (!running) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);

      if (burstRef.current !== lastBurst) {
        spawn(mobile ? 28 : 54, true);
        lastBurst = burstRef.current;
      }

      if (particles.length < cap) spawn(cap - particles.length);

      const windX = pointer.vx * 18;
      const windY = pointer.vy * 10;

      for (const p of particles) {
        p.x += p.vx + windX * 0.08;
        p.y += p.vy + windY * 0.04;
        p.vx *= 0.99;
        if (p.y < -8) {
          p.y = h + 6;
          p.x = Math.random() * w;
        }
        if (p.x < -8) p.x = w + 6;
        if (p.x > w + 8) p.x = -6;
        ctx.beginPath();
        ctx.fillStyle = `hsla(${p.hue}, 100%, 62%, ${p.a})`;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      pointer.vx *= 0.86;
      pointer.vy *= 0.86;
      raf = requestAnimationFrame(loop);
    };

    resize();
    spawn(cap);
    if (!reduce) loop();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", onVis);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.spice} aria-hidden="true" />;
}
