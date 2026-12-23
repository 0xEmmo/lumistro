"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import styles from "./Cursor.module.css";

/**
 * A point of light that streaks in the direction it moves, the way a moving
 * lamp does on a long exposure. Over anything marked data-cursor it opens into
 * a disc carrying that label. Only for fine pointers; touch never sees it.
 */
export default function Cursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dot = dotRef.current;
    const label = labelRef.current;
    if (!dot || !label) return;
    document.documentElement.classList.add("has-cursor");

    let x = -100, y = -100, cx = -100, cy = -100, raf = 0, seen = false;
    let active = "";

    const onMove = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!seen) {
        cx = x;
        cy = y;
        seen = true;
        dot.style.opacity = "1";
      }
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-cursor], a, button");
      const next = target ? target.dataset.cursor ?? "link" : "";
      if (next !== active) {
        active = next;
        dot.dataset.state = next === "" ? "" : next === "link" ? "link" : "label";
        label.textContent = next !== "" && next !== "link" ? next : "";
      }
    };
    const onLeave = () => {
      dot.style.opacity = "0";
      seen = false;
    };

    const loop = () => {
      const dx = x - cx;
      const dy = y - cy;
      cx += dx * 0.24;
      cy += dy * 0.24;
      const speed = Math.min(Math.hypot(dx, dy), 160);
      const angle = Math.atan2(dy, dx);
      const stretch = active === "" ? 1 + speed / 28 : 1;
      dot.style.transform = `translate3d(${cx}px, ${cy}px, 0) rotate(${angle}rad) scaleX(${stretch}) scaleY(${1 / Math.sqrt(stretch)})`;
      label.style.transform = `rotate(${-angle}rad)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.documentElement.classList.remove("has-cursor");
    };
  }, []);

  // Reset hover state after navigating, since the element under it changed.
  useEffect(() => {
    if (dotRef.current) dotRef.current.dataset.state = "";
    if (labelRef.current) labelRef.current.textContent = "";
  }, [pathname]);

  return (
    <div ref={dotRef} className={styles.cursor} aria-hidden="true">
      <span ref={labelRef} className={styles.label} />
    </div>
  );
}
