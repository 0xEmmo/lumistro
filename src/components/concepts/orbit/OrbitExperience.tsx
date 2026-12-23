"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CONTACTS, FEATURED, ROLE, type FeaturedProject } from "@/content/concepts";
import DevicePreview from "@/components/concepts/DevicePreview";
import { prefersReducedMotion, watchVisibility } from "@/lib/motion";
import styles from "./orbit.module.css";

type Card = {
  project: FeaturedProject;
  kind: "desktop" | "mobile";
  src: string;
};

export default function OrbitExperience() {
  const cards = useMemo<Card[]>(() => {
    const list: Card[] = [];
    for (let i = 0; i < 16; i++) {
      const project = FEATURED[i % FEATURED.length];
      const kind = i % 2 === 0 ? "desktop" : "mobile";
      list.push({ project, kind, src: kind === "desktop" ? project.desktop : project.mobile });
    }
    return list;
  }, []);

  const ringRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<number | null>(null);
  const [front, setFront] = useState(0);
  const [open, setOpen] = useState<FeaturedProject | null>(null);
  const [invert, setInvert] = useState(false);

  useEffect(() => {
    const ring = ringRef.current;
    if (!ring) return;
    const reduced = prefersReducedMotion();
    const count = cards.length;
    const step = 360 / count;
    let rot = 0;
    let vel = reduced ? 0 : 0.045;
    let dragging = false;
    let lastX = 0;
    let lastT = 0;
    let moved = 0;
    let tiltX = 8;
    let tiltY = 0;
    let targetTiltX = 8;
    let targetTiltY = 0;
    let hidden = document.hidden;
    let raf = 0;
    let running = true;
    let snap = false;
    let lastFront = -1;
    let pressedCard: number | null = null;

    const nearest = () => {
      const idx = Math.round(-rot / step);
      return ((idx % count) + count) % count;
    };

    const apply = () => {
      ring.style.transform = `rotateX(${tiltX}deg) rotateY(${rot}deg)`;
      const skew = Math.max(-10, Math.min(10, vel * 18));
      ring.querySelectorAll<HTMLElement>("[data-card]").forEach((el, i) => {
        const lift = hoverRef.current === i ? 28 : 0;
        el.style.transform = `rotateY(${i * step}deg) translateZ(var(--radius)) rotateZ(${skew * 0.15}deg) translateY(${-lift}px)`;
      });
      const nextFront = nearest();
      if (nextFront !== lastFront) {
        lastFront = nextFront;
        setFront(nextFront);
      }
    };

    const onDown = (e: PointerEvent) => {
      dragging = true;
      snap = false;
      moved = 0;
      lastX = e.clientX;
      lastT = performance.now();
      vel = 0;
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const card = hit?.closest("[data-card]") as HTMLElement | null;
      pressedCard = card ? Number(card.dataset.card) : null;
      ring.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      targetTiltY = nx * 8;
      targetTiltX = 8 + ny * -5;
      if (!dragging) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      moved += Math.abs(dx);
      rot += dx * 0.28;
      vel = dx * 0.28 * (16 / Math.max(now - lastT, 8));
      lastX = e.clientX;
      lastT = now;
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      snap = true;
      if (moved < 8 && pressedCard !== null) {
        setOpen(cards[pressedCard].project);
      }
      pressedCard = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      snap = false;
      vel += e.deltaY * 0.012 + e.deltaX * 0.012;
    };

    ring.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    ring.addEventListener("wheel", onWheel, { passive: false });
    const stopVis = watchVisibility((v) => {
      hidden = v;
    });

    const tick = () => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      if (hidden) return;
      tiltX += (targetTiltX - tiltX) * 0.08;
      tiltY += (targetTiltY - tiltY) * 0.08;
      ring.parentElement!.style.transform = `rotateY(${tiltY}deg)`;
      if (!dragging) {
        if (!reduced) rot += vel;
        vel *= 0.945;
        if (snap || Math.abs(vel) < 0.02) {
          const target = -nearest() * step;
          let diff = target - rot;
          while (diff > 180) diff -= 360;
          while (diff < -180) diff += 360;
          rot += diff * 0.12;
          if (Math.abs(diff) < 0.05) {
            rot = target;
            vel = 0;
            snap = false;
          }
        }
      }
      apply();
    };
    tick();

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      stopVis();
      ring.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      ring.removeEventListener("wheel", onWheel);
    };
  }, [cards]);

  return (
    <div className={invert ? `${styles.page} ${styles.invert}` : styles.page}>
      <header className={styles.top}>
        <p>Emmanuel Balogun</p>
        <p>{ROLE}</p>
        <button type="button" onClick={() => setInvert((v) => !v)}>
          {invert ? "Paper" : "Ink"}
        </button>
      </header>

      <section className={styles.hero}>
        <h1 className={styles.above}>FULL-STACK</h1>
        <div className={styles.stage}>
          <div className={styles.tilt}>
            <div ref={ringRef} className={styles.ring}>
              {cards.map((card, i) => (
                <button
                  key={`${card.project.slug}-${i}`}
                  type="button"
                  data-card={i}
                  className={[
                    styles.card,
                    card.kind === "mobile" ? styles.cardMobile : styles.cardDesk,
                    front === i ? styles.front : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{ transform: `rotateY(${(360 / cards.length) * i}deg) translateZ(var(--radius))` }}
                  onMouseEnter={() => {
                    hoverRef.current = i;
                  }}
                  onMouseLeave={() => {
                    hoverRef.current = null;
                  }}
                >
                  <span className={styles.kind}>{card.kind}</span>
                  <Image
                    src={card.src}
                    alt={`${card.project.name} ${card.kind} preview`}
                    width={card.kind === "desktop" ? 720 : 390}
                    height={card.kind === "desktop" ? 450 : 844}
                    className={card.kind === "mobile" ? styles.shotMobile : styles.shot}
                    priority={i < 4}
                  />
                  <strong>{card.project.name}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
        <h1 className={styles.below}>&amp; MOBILE</h1>
        <div className={styles.copy}>
          <p className={styles.headline}>Products that work on every screen.</p>
          <p>Web platforms and mobile apps, engineered end to end. Drag or scroll to orbit the work.</p>
        </div>
      </section>

      {open && (
        <aside className={styles.drawer} role="dialog" aria-label={`${open.name} preview`}>
          <button type="button" className={styles.close} onClick={() => setOpen(null)}>
            Close
          </button>
          <p className={styles.meta}>{open.role}</p>
          <h2>{open.name}</h2>
          <p>{open.summary}</p>
          <p className={styles.meta}>{open.stack}</p>
          <DevicePreview project={open} />
          <div className={styles.links}>
            <a href={open.live} target="_blank" rel="noreferrer">
              Open live
            </a>
            {open.prototype && (
              <a href={open.prototype} target="_blank" rel="noreferrer">
                Prototype
              </a>
            )}
          </div>
        </aside>
      )}

      <footer className={styles.foot}>
        <a href={`mailto:${CONTACTS.email}`}>{CONTACTS.email}</a>
        <a href={CONTACTS.github}>GitHub</a>
        <a href={CONTACTS.linkedin}>LinkedIn</a>
        <a href={CONTACTS.instagram}>Instagram</a>
      </footer>
    </div>
  );
}
