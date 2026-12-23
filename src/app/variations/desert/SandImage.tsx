"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { SandReveal } from "./_scene/sandReveal";
import styles from "./desert.module.css";

type Props = { src: string; alt: string; width: number; height: number; sizes: string };

/** A screenshot that resolves out of blowing sand when it scrolls into view. */
export default function SandImage({ src, alt, width, height, sizes }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fx = new SandReveal(canvas);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          fx.reveal();
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(wrap);
    const onEnter = () => fx.gust();
    wrap.addEventListener("pointerenter", onEnter);
    const ro = new ResizeObserver(() => fx.resize());
    ro.observe(wrap);
    return () => {
      io.disconnect();
      ro.disconnect();
      wrap.removeEventListener("pointerenter", onEnter);
      fx.dispose();
    };
  }, []);

  return (
    <div ref={wrapRef} className={styles.shot}>
      <Image src={src} alt={alt} width={width} height={height} sizes={sizes} className={styles.shotImg} />
      <canvas ref={canvasRef} className={styles.shotFx} aria-hidden="true" />
    </div>
  );
}
