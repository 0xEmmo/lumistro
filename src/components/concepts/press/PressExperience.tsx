"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { CONTACTS, FEATURED, ROLE } from "@/content/concepts";
import { prefersReducedMotion, watchVisibility } from "@/lib/motion";
import styles from "./press.module.css";

type Point = { x: number; y: number; px: number; py: number; pinned?: boolean };

export default function PressExperience() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = prefersReducedMotion();
    let w = Math.min(window.innerWidth * (window.innerWidth < 768 ? 0.42 : 0.48), 520);
    let h = Math.min(window.innerHeight * 0.78, 760);
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
    const resize = () => {
      w = Math.min(window.innerWidth * (window.innerWidth < 768 ? 0.42 : 0.48), 520);
      h = Math.min(window.innerHeight * 0.78, 760);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const segs = 14;
    const rest = 16;
    const originX = () => w * (window.innerWidth < 768 ? 0.52 : 0.55);
    const points: Point[] = Array.from({ length: segs }, (_, i) => ({
      x: originX(),
      y: reduced ? 40 + i * rest : -80 + i * rest,
      px: originX(),
      py: reduced ? 40 + i * rest : -80 + i * rest,
      pinned: i === 0,
    }));

    let grab: number | null = null;
    let hidden = document.hidden;
    let raf = 0;
    let running = true;
    const mouse = { x: 0, y: 0 };

    const onDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      const badge = points[points.length - 1];
      if (Math.hypot(mouse.x - badge.x, mouse.y - badge.y) < 96) {
        grab = points.length - 1;
        canvas.setPointerCapture(e.pointerId);
      }
    };
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const onUp = () => {
      grab = null;
    };

    const step = () => {
      points[0].x = originX();
      points[0].y = 0;
      for (const p of points) {
        if (p.pinned) continue;
        const vx = (p.x - p.px) * 0.985;
        const vy = (p.y - p.py) * 0.985;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy + (reduced ? 0 : 0.42);
      }
      if (grab !== null) {
        points[grab].x = mouse.x;
        points[grab].y = mouse.y;
      }
      for (let k = 0; k < 8; k++) {
        for (let i = 0; i < points.length - 1; i++) {
          const a = points[i];
          const b = points[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.0001;
          const diff = (dist - rest) / dist;
          if (!a.pinned) {
            a.x += dx * 0.5 * diff;
            a.y += dy * 0.5 * diff;
          }
          if (!b.pinned && grab !== i + 1) {
            b.x -= dx * 0.5 * diff;
            b.y -= dy * 0.5 * diff;
          }
        }
      }
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#0B0B0B";
      ctx.lineWidth = 10;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
      ctx.strokeStyle = "#F02D1E";
      ctx.lineWidth = 2;
      ctx.stroke();

      const badge = points[points.length - 1];
      const prev = points[points.length - 2];
      const angle = Math.atan2(badge.y - prev.y, badge.x - prev.x) - Math.PI / 2;
      ctx.save();
      ctx.translate(badge.x, badge.y);
      ctx.rotate(angle);
      ctx.fillStyle = "#F2EFE9";
      ctx.strokeStyle = "#0B0B0B";
      ctx.lineWidth = 2;
      ctx.fillRect(-62, -8, 124, 168);
      ctx.strokeRect(-62, -8, 124, 168);
      ctx.fillStyle = "#F02D1E";
      ctx.fillRect(-62, -8, 124, 18);
      ctx.fillStyle = "#0B0B0B";
      ctx.font = "700 28px Anton, sans-serif";
      ctx.fillText("EB", -18, 48);
      ctx.font = "700 13px Anton, sans-serif";
      ctx.fillText("LUMISTRO", -34, 72);
      ctx.font = "9px 'IBM Plex Mono', monospace";
      ctx.fillText("FULL-STACK & MOBILE", -50, 92);
      ctx.fillText("APP DEVELOPER", -38, 104);
      for (let i = 0; i < 22; i++) {
        ctx.fillRect(-48 + i * 4.2, 122, i % 3 === 0 ? 2.4 : 1.2, 22);
      }
      ctx.restore();
    };

    const tick = () => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      if (hidden) return;
      if (!reduced) step();
      draw();
    };
    tick();

    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("resize", resize);
    const stopVis = watchVisibility((v) => {
      hidden = v;
    });

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      stopVis();
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    FEATURED.forEach((project) => {
      const img = new window.Image();
      img.src = project.desktop;
    });
  }, []);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    let x = 0;
    let y = 0;
    let tx = 0;
    let ty = 0;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      tx = e.clientX + 24;
      ty = e.clientY + 24;
    };
    const tick = () => {
      x += (tx - x) * 0.16;
      y += (ty - y) * 0.16;
      preview.style.transform = `translate(${x}px, ${y}px) rotate(-6deg)`;
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", onMove);
    tick();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.grid} aria-hidden="true" />
      <div className={styles.wipe} aria-hidden="true" />
      <header className={styles.hero}>
        <p className={styles.meta}>Emmanuel Balogun · {ROLE}</p>
        <h1>
          <span>FULL-STACK</span>
          <span>&amp; MOBILE</span>
          <span>DEVELOPER</span>
        </h1>
        <p className={styles.strap}>From interface to infrastructure.</p>
        <p className={styles.sub}>
          I build production web platforms and mobile apps: fast interfaces, reliable backends, payments
          that reconcile.
        </p>
      </header>

      <canvas ref={canvasRef} className={styles.lanyard} aria-label="Draggable identity badge" />

      <section className={styles.index}>
        {FEATURED.map((project, i) => (
          <a
            key={project.slug}
            href={project.live}
            target="_blank"
            rel="noreferrer"
            className={hot === i ? `${styles.row} ${styles.rowHot}` : styles.row}
            onMouseEnter={() => setHot(i)}
            onMouseLeave={() => setHot(null)}
          >
            <span>{project.index}</span>
            <strong>{project.short}</strong>
            <em>{project.stack}</em>
          </a>
        ))}
      </section>

      <div
        ref={previewRef}
        className={hot === null ? styles.preview : `${styles.preview} ${styles.previewOn}`}
      >
        {hot !== null && (
          <Image
            src={FEATURED[hot].desktop}
            alt=""
            width={420}
            height={260}
            className={styles.previewShot}
            priority
          />
        )}
      </div>

      <footer className={styles.foot}>
        <a href={`mailto:${CONTACTS.email}`}>{CONTACTS.email}</a>
        <a href={CONTACTS.github}>GitHub</a>
        <a href={CONTACTS.linkedin}>LinkedIn</a>
        <a href={CONTACTS.instagram}>Instagram</a>
      </footer>
    </div>
  );
}
