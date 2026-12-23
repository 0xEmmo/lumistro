"use client";

import { useEffect, useRef, useState } from "react";
import { site, intro } from "@/content/site";
import { getGsap, prefersReducedMotion } from "@/lib/motion";
import { LightField } from "@/lib/lightfield";
import LagosTime from "./LagosTime";
import styles from "./Hero.module.css";

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export default function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const statementRef = useRef<HTMLParagraphElement>(null);
  const [mode, setMode] = useState<"pending" | "light" | "static">("pending");

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    if (prefersReducedMotion()) {
      const id = requestAnimationFrame(() => setMode("static"));
      return () => cancelAnimationFrame(id);
    }

    let field: LightField | null = null;
    let cancelled = false;
    const cleanups: (() => void)[] = [];

    const boot = async () => {
      const family = getComputedStyle(document.documentElement).getPropertyValue("--font-anybody").trim() || "sans-serif";
      try {
        await Promise.race([document.fonts.load(`800 100px ${family}`), new Promise((r) => setTimeout(r, 2500))]);
      } catch {}
      if (cancelled) return;
      try {
        field = new LightField({
          canvas,
          lines: [site.firstName.toUpperCase(), site.lastName.toUpperCase()],
          fontFamily: family,
          background: [11 / 255, 21 / 255, 38 / 255],
          onReady: () => {
            if (!field) return;
            section.style.setProperty("--name-bottom", `${field.layout.bottom}px`);
            section.style.setProperty("--name-left", `${field.layout.left}px`);
          },
        });
      } catch {
        setMode("static");
        return;
      }
      field.resize();
      setMode("light");
      field.start();

      const toLocal = (clientX: number, clientY: number) => {
        const r = canvas.getBoundingClientRect();
        field?.setPointer(clientX - r.left, clientY - r.top);
      };
      const onMouse = (e: MouseEvent) => toLocal(e.clientX, e.clientY);
      const onTouch = (e: TouchEvent) => {
        const t = e.touches[0];
        if (t) toLocal(t.clientX, t.clientY);
      };
      const onLeave = () => field?.clearPointer();
      window.addEventListener("mousemove", onMouse, { passive: true });
      window.addEventListener("touchstart", onTouch, { passive: true });
      window.addEventListener("touchmove", onTouch, { passive: true });
      document.documentElement.addEventListener("mouseleave", onLeave);
      cleanups.push(() => {
        window.removeEventListener("mousemove", onMouse);
        window.removeEventListener("touchstart", onTouch);
        window.removeEventListener("touchmove", onTouch);
        document.documentElement.removeEventListener("mouseleave", onLeave);
      });

      let resizeTimer = 0;
      const onResize = () => {
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => field?.resize(), 150);
      };
      window.addEventListener("resize", onResize);
      cleanups.push(() => window.removeEventListener("resize", onResize));

      // Only spend frames while the hero is on screen.
      const io = new IntersectionObserver(([entry]) => (entry.isIntersecting ? field?.start() : field?.stop()));
      io.observe(section);
      const onVis = () => (document.hidden ? field?.stop() : field?.start());
      document.addEventListener("visibilitychange", onVis);
      cleanups.push(() => {
        io.disconnect();
        document.removeEventListener("visibilitychange", onVis);
      });

      const { ScrollTrigger } = getGsap();
      const words = Array.from(statementRef.current?.querySelectorAll<HTMLElement>("[data-word]") ?? []);
      const st = ScrollTrigger.create({
        trigger: section,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          const p = self.progress;
          field?.setRelease(smooth(0.04, 0.42, p));
          field?.setVisibility(1 - smooth(0.9, 1, p) * 0.5);
          if (overlayRef.current) {
            const o = 1 - smooth(0, 0.16, p);
            overlayRef.current.style.opacity = String(o);
            overlayRef.current.style.visibility = o < 0.01 ? "hidden" : "visible";
          }
          if (statementRef.current) statementRef.current.style.opacity = String(smooth(0.2, 0.36, p));
          const local = smooth(0.34, 0.86, p) * (words.length + 4);
          words.forEach((w, i) => {
            const lit = Math.min(1, Math.max(0, local - i));
            w.style.opacity = String(0.14 + lit * 0.86);
          });
        },
      });
      cleanups.push(() => st.kill());
    };

    boot();
    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
      field?.dispose();
    };
  }, []);

  const words = intro.statement.split(" ");

  return (
    <section ref={sectionRef} id="top" className={styles.hero} data-mode={mode} aria-labelledby="hero-name">
      <div className={styles.stage}>
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

        <div ref={overlayRef} className={styles.overlay}>
          <h1 id="hero-name" className={`display ${styles.name}`}>
            <span>{site.firstName}</span> <span>{site.lastName}</span>
          </h1>
          <p className={styles.role}>{site.role}</p>
          <div className={styles.foot}>
            <p className={styles.lede}>{intro.lede}</p>
            <dl className={styles.meta}>
              <div>
                <dt>Based in</dt>
                <dd>{site.location}</dd>
              </div>
              <div>
                <dt>Local time</dt>
                <dd>
                  <LagosTime />
                </dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{site.availability}</dd>
              </div>
            </dl>
          </div>
          <p className={styles.cue} aria-hidden="true">
            <span className={styles.cueLine} />
            Scroll
          </p>
        </div>

        <p ref={statementRef} className={styles.statement}>
          {words.map((w, i) => (
            <span key={i} data-word="">
              {w}{" "}
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}
