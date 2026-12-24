"use client";

import { useEffect, useRef } from "react";
import { DesertScene } from "./_scene/DesertScene";
import { bus } from "./_scene/bus";
import type { SceneData } from "./_scene/core/types";
import styles from "./desert.module.css";

/** The fixed WebGL desert behind the page, with a painted fallback underneath it. */
export default function Scene({ data }: { data: SceneData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = DesertScene.create(canvas, data);
    if (!scene) bus.mode.set("fallback");
    return () => {
      scene?.dispose();
    };
  }, [data]);

  return (
    <div className={styles.stage} aria-hidden="true">
      <svg className={styles.fallback} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <linearGradient id="dd-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7d8a92" />
            <stop offset="0.64" stopColor="#e8cfa6" />
          </linearGradient>
          <radialGradient id="dd-sun" cx="0.06" cy="0.56" r="0.55">
            <stop offset="0" stopColor="#fff1d6" stopOpacity="0.95" />
            <stop offset="0.12" stopColor="#f6c286" stopOpacity="0.55" />
            <stop offset="1" stopColor="#f6c286" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="1440" height="900" fill="url(#dd-sky)" />
        <rect width="1440" height="900" fill="url(#dd-sun)" />
        <path d="M0 600 C 220 566 360 612 540 584 S 900 548 1110 590 S 1340 566 1440 578 V900 H0Z" fill="#c78d58" />
        <path d="M0 668 C 170 624 320 694 540 652 S 870 612 1050 668 S 1300 632 1440 652 V900 H0Z" fill="#a66d3e" />
        <path d="M0 760 C 230 706 390 790 650 736 S 1010 704 1190 766 S 1360 736 1440 746 V900 H0Z" fill="#6b432f" />
      </svg>
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}
