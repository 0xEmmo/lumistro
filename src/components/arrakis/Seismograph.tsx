"use client";

import { useEffect, useRef } from "react";
import { engine } from "@/lib/arrakis/engine";

export default function Seismograph() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const samples = new Array<number>(180).fill(0);
    let raf = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const spike = engine.seismographPeak;
      const impulse = engine.seismoImpulse;
      const rest = Math.sin(performance.now() * 0.004) * 0.045 + (Math.random() - 0.5) * 0.03;
      const burst = impulse > 0.04 ? Math.sin(performance.now() * 0.08) * impulse * 1.15 : 0;
      const value = rest + burst + (spike > 0.08 ? (Math.random() - 0.5) * spike * 0.55 : 0);
      samples.push(value);
      samples.shift();

      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(232, 213, 183, 0.16)";
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = spike > 0.2 ? "#38bdf8" : "#d98a36";
      ctx.lineWidth = (spike > 0.2 ? 2.2 : 1.5) * dpr;
      samples.forEach((sample, i) => {
        const x = (i / (samples.length - 1)) * w;
        const y = h * 0.5 - sample * h * 0.42;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      if (hudRef.current && hudRef.current.textContent !== engine.hud) {
        hudRef.current.textContent = engine.hud;
      }
      root.dataset.hud = engine.hud;
      root.dataset.seismoPeak = engine.seismographPeak.toFixed(3);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      ref={rootRef}
      className="seismo"
      data-seismograph="true"
      data-seismo-peak="0.020"
      data-hud={engine.hud}
    >
      <p className="seismo-hud" ref={hudRef}>
        {engine.hud}
      </p>
      <canvas ref={canvasRef} className="seismo-canvas" width={360} height={48} />
    </div>
  );
}
