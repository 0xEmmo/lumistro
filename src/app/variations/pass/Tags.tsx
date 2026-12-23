"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import styles from "./pass.module.css";

const TAGS = [
  { href: "#work", label: "Work", tone: "paper", string: 22 },
  { href: "#experience", label: "Experience", tone: "orange", string: 40 },
  { href: "#about", label: "About", tone: "paper", string: 28 },
  { href: "#contact", label: "Contact", tone: "ink", string: 48 },
] as const;

type Swing = { angle: number; velocity: number; stretch: number; stretchV: number; held: boolean; lastAngle: number };

/**
 * Section navigation as paper tags hanging on strings. Each tag is a damped pendulum: the
 * pointer brushing past, hovering, focusing and scrolling all set it swinging, and it can be
 * tugged. They are ordinary links, so they work without JavaScript and from the keyboard.
 */
export default function Tags() {
  const navRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const items = Array.from(nav.querySelectorAll<HTMLElement>("[data-tag]"));
    const links = items.map((item) => item.querySelector<HTMLAnchorElement>("a")!);
    const swings: Swing[] = items.map(() => ({ angle: 0, velocity: 0, stretch: 0, stretchV: 0, held: false, lastAngle: 0 }));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = performance.now();
    let lastX = 0;
    let lastT = 0;
    let scrollY = window.scrollY;
    let drag: { index: number; pointerId: number; startX: number; startY: number; moved: boolean; offsetY: number } | null =
      null;
    let suppressClick = false;

    const pivot = (i: number) => {
      const box = nav.getBoundingClientRect();
      const item = items[i];
      return { x: box.left + item.offsetLeft + item.offsetWidth / 2, y: box.top + item.offsetTop };
    };

    const kick = (i: number, amount: number) => {
      if (reduced) return;
      swings[i].velocity += amount;
      wake();
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      let moving = false;
      swings.forEach((s, i) => {
        if (!s.held) {
          const omega2 = 26 - i * 2.2;
          s.velocity += (-omega2 * Math.sin(s.angle) - 1.5 * s.velocity) * dt;
          s.angle += s.velocity * dt;
          s.stretchV += (-260 * s.stretch - 16 * s.stretchV) * dt;
          s.stretch += s.stretchV * dt;
        } else if (dt > 0) {
          s.velocity = (s.angle - s.lastAngle) / dt;
        }
        s.lastAngle = s.angle;
        if (s.held || Math.abs(s.angle) > 0.0015 || Math.abs(s.velocity) > 0.002 || Math.abs(s.stretch) > 0.2) moving = true;
        const item = items[i];
        item.style.transform = `rotate(${s.angle.toFixed(4)}rad)`;
        item.style.setProperty("--stretch", `${s.stretch.toFixed(1)}px`);
      });
      if (moving) raf = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };

    const onMove = (event: PointerEvent) => {
      const now = event.timeStamp;
      const dtp = Math.max(8, now - lastT);
      const vx = lastT ? ((event.clientX - lastX) / dtp) * 1000 : 0;
      lastX = event.clientX;
      lastT = now;
      if (drag) {
        const s = swings[drag.index];
        const p = pivot(drag.index);
        const dx = event.clientX - p.x;
        const dy = Math.max(1, event.clientY - p.y);
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true;
        s.angle = Math.max(-1.2, Math.min(1.2, -Math.atan2(dx, dy)));
        const rest = TAGS[drag.index].string + drag.offsetY;
        s.stretch = Math.max(0, Math.min(70, Math.hypot(dx, dy) - rest));
        wake();
        return;
      }
      if (reduced || event.pointerType !== "mouse") return;
      items.forEach((item, i) => {
        const r = item.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height * 0.7;
        const d = Math.hypot(event.clientX - cx, event.clientY - cy);
        if (d < 120) kick(i, (vx / 1000) * 0.9 * (1 - d / 120));
      });
    };

    const onDown = (i: number) => (event: PointerEvent) => {
      if (event.button > 0) return;
      const link = links[i];
      try {
        link.setPointerCapture(event.pointerId);
      } catch {
        /* best effort */
      }
      const p = pivot(i);
      drag = {
        index: i,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        offsetY: Math.max(0, event.clientY - p.y - TAGS[i].string),
      };
      swings[i].held = !reduced;
    };

    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const s = swings[drag.index];
      s.held = false;
      s.velocity = Math.max(-14, Math.min(14, s.velocity));
      suppressClick = drag.moved;
      drag = null;
      wake();
    };

    const onClick = (event: MouseEvent) => {
      if (suppressClick) {
        event.preventDefault();
        suppressClick = false;
      }
    };

    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - scrollY;
      scrollY = y;
      if (reduced || Math.abs(dy) < 1) return;
      swings.forEach((_, i) => kick(i, Math.max(-1.4, Math.min(1.4, dy * 0.0045 * (i % 2 ? 1 : -1.2)))));
    };

    const cleanups: (() => void)[] = [];
    links.forEach((link, i) => {
      const down = onDown(i);
      const enter = (event: PointerEvent) => {
        if (event.pointerType === "mouse") kick(i, (lastX < link.getBoundingClientRect().left + 40 ? 1 : -1) * 1.6);
      };
      const focus = () => kick(i, 2);
      link.addEventListener("pointerdown", down);
      link.addEventListener("pointerenter", enter);
      link.addEventListener("focus", focus);
      link.addEventListener("click", onClick);
      cleanups.push(() => {
        link.removeEventListener("pointerdown", down);
        link.removeEventListener("pointerenter", enter);
        link.removeEventListener("focus", focus);
        link.removeEventListener("click", onClick);
      });
    });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("scroll", onScroll, { passive: true });

    // A small hello: the tags swing in once when the page opens.
    const hello = reduced ? 0 : window.setTimeout(() => swings.forEach((_, i) => kick(i, 1.4 + i * 0.35)), 900);

    // Which section is on screen.
    const sections = TAGS.map((t) => document.querySelector<HTMLElement>(t.href)).filter((s): s is HTMLElement => !!s);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(`#${entry.target.id}`);
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    sections.forEach((s) => observer.observe(s));
    const onTop = () => {
      if (window.scrollY < window.innerHeight * 0.5) setActive(null);
    };
    window.addEventListener("scroll", onTop, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(hello);
      cleanups.forEach((fn) => fn());
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onTop);
      observer.disconnect();
    };
  }, []);

  return (
    <nav ref={navRef} className={styles.tags} aria-label="Sections" data-on={active ? active.slice(1) : "top"}>
      <span className={styles.rail} aria-hidden="true" />
      <ul className={styles.tagList}>
        {TAGS.map((tag) => (
          <li key={tag.href} data-tag="" className={styles.tagItem} style={{ "--string": `${tag.string}px` } as CSSProperties}>
            <a
              href={tag.href}
              className={styles.tag}
              data-tone={tag.tone}
              draggable={false}
              aria-current={active === tag.href ? "true" : undefined}
            >
              <span className={styles.tagHole} aria-hidden="true" />
              <span className={styles.tagLabel}>{tag.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
