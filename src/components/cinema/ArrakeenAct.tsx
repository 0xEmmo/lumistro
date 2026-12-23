"use client";

import { useEffect, useRef } from "react";
import { capabilities } from "@/content/site";
import styles from "./cinema.module.css";

export default function ArrakeenAct() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    const section = sectionRef.current;
    if (!video || !section) return;
    video.play().catch(() => undefined);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;

    let raf = 0;
    const tick = () => {
      const rect = section.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -rect.top / Math.max(rect.height - window.innerHeight, 1)));
      const scale = 1.08 - progress * 0.06;
      const y = progress * 28;
      video.style.transform = `translate3d(0, ${y}px, 0) scale(${scale})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section ref={sectionRef} className={styles.arrakeen} id="arrakeen" aria-label="Arrakeen">
      <div className={styles.arrakeenSticky}>
        <video
          ref={videoRef}
          className={styles.arrakeenVideo}
          poster="/dune/dune-ornithopter-poster.jpg"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
        >
          <source src="/dune/dune-ornithopter.mp4" type="video/mp4" />
        </video>
        <div className={styles.arrakeenScrim} />
        <div className={styles.arrakeenInner}>
          <p className={styles.actLabel}>Act II — Arrakeen</p>
          <h2 className={styles.arrakeenTitle}>Platforms that hold under pressure.</h2>
          <p className={styles.arrakeenLead}>
            Web systems and mobile applications built as one product: interface, data, payments and
            the operational tools that keep them honest.
          </p>
          <div className={styles.matrix}>
            <div className={styles.matrixCol}>
              <h3>Web Platforms</h3>
              <ul>
                {capabilities.web.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className={styles.matrixCol}>
              <h3>Mobile Applications</h3>
              <ul>
                {capabilities.mobile.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
