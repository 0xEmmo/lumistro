"use client";

import { useEffect, useRef } from "react";
import { engine } from "@/lib/arrakis/engine";
import { drawParticles } from "@/lib/arrakis/particles";
import { createDesertRenderer, type DesertRenderer } from "@/lib/arrakis/renderer";

export default function ArrakisStage() {
  const desertRef = useRef<HTMLCanvasElement>(null);
  const particleRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const desert = desertRef.current;
    const particles = particleRef.current;
    const wrap = wrapRef.current;
    if (!desert || !particles || !wrap) return;

    let renderer: DesertRenderer | null = null;
    try {
      renderer = createDesertRenderer(desert);
    } catch (error) {
      console.error("Desert renderer failed", error);
      engine.setShader(false, "none");
    }

    let raf = 0;
    const loop = (now: number) => {
      engine.tick(now);
      engine.publish();
      renderer?.draw();
      drawParticles(particles);
      const shake = engine.shake;
      if (shake > 0.02) {
        const dx = (Math.random() - 0.5) * 6 * shake;
        const dy = (Math.random() - 0.5) * 5 * shake;
        wrap.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
      } else {
        wrap.style.transform = "translate3d(0,0,0)";
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onPointer = (event: PointerEvent) => {
      engine.setPointer(event.clientX / window.innerWidth, event.clientY / window.innerHeight);
    };
    const onScroll = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      engine.setScroll(window.scrollY / max);
    };
    const onResize = () => renderer?.resize();

    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    onScroll();
    engine.publish();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      renderer?.destroy();
    };
  }, []);

  return (
    <div className="arrakis-stage" ref={wrapRef} aria-hidden="true">
      <canvas ref={desertRef} className="arrakis-desert" data-desert-canvas="true" />
      <canvas ref={particleRef} className="arrakis-particles" />
      <div className="arrakis-scrim" />
    </div>
  );
}
