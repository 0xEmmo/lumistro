import type { CSSProperties, ReactNode } from "react";
import type { Glyph, Tone } from "./apps";
import styles from "../os.module.css";

export function toneVars(tone: Tone): CSSProperties {
  return { "--tone-a": tone.from, "--tone-b": tone.to, "--tone-ink": tone.ink } as CSSProperties;
}

/** A LumiOS app tile: the leaf-shaped icon with its glyph. */
export function Tile({ glyph, tone, size = "md" }: { glyph: Glyph; tone: Tone; size?: "xs" | "sm" | "md" | "lg" | "fill" }) {
  return (
    <span className={styles.tile} data-size={size} style={toneVars(tone)} aria-hidden="true">
      <GlyphMark glyph={glyph} />
    </span>
  );
}

export function GlyphMark({ glyph }: { glyph: Glyph }) {
  if (glyph === "monogram") return <span className={styles.monogram}>E</span>;
  return (
    <svg
      className={styles.glyph}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[glyph]}
    </svg>
  );
}

const dot = { fill: "currentColor", stroke: "none" } as const;

const paths: Record<Exclude<Glyph, "monogram">, ReactNode> = {
  ticket: (
    <>
      <path d="M7 9.5h18a1.5 1.5 0 0 1 1.5 1.5v2.6a2.4 2.4 0 0 0 0 4.8V21a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 21v-2.6a2.4 2.4 0 0 0 0-4.8V11A1.5 1.5 0 0 1 7 9.5z" />
      <path d="M20 12.2v7.6" strokeDasharray="1.2 2.6" strokeWidth={2} />
    </>
  ),
  route: (
    <>
      <path d="M8 23c0-5.2 4-6.8 8-6.8s8-1.6 8-7" />
      <circle cx="8" cy="24.2" r="2.7" {...dot} />
      <circle cx="24" cy="8.6" r="2.6" />
    </>
  ),
  bowl: (
    <>
      <path d="M5.5 15.5h21a10.5 10.5 0 0 1-21 0z" />
      <path d="M12.5 11.2c0-1.7 1.6-2 1.6-3.7M18.2 11.2c0-1.7 1.6-2 1.6-3.7" strokeWidth={2} />
    </>
  ),
  bridge: (
    <>
      <path d="M4.5 19.5h23" />
      <path d="M7 19.5c3-7.6 15-7.6 18 0" />
      <path d="M10 19.5v6M22 19.5v6" />
      <path d="M13 15.6v3.9M16 14.4v5.1M19 15.6v3.9" strokeWidth={1.6} />
    </>
  ),
  coins: (
    <>
      <circle cx="24" cy="16" r="2.7" {...dot} />
      <circle cx="20" cy="22.9" r="2.7" {...dot} />
      <circle cx="12" cy="22.9" r="2.7" {...dot} />
      <circle cx="8" cy="16" r="2.7" {...dot} />
      <circle cx="12" cy="9.1" r="2.7" {...dot} />
      <circle cx="20" cy="9.1" r="2.7" {...dot} />
      <circle cx="16" cy="16" r="2" strokeWidth={1.8} />
    </>
  ),
  drop: (
    <>
      <path d="M16 5.5c4.6 6.1 7.6 10.1 7.6 14.1a7.6 7.6 0 0 1-15.2 0c0-4 3-8 7.6-14.1z" />
      <path d="M12.6 19.6a3.5 3.5 0 0 0 2.6 3.5" strokeWidth={1.8} />
    </>
  ),
  calendar: (
    <>
      <rect x="6" y="8" width="20" height="18" rx="4.5" />
      <path d="M6.5 13.5h19M11.5 5.5v4M20.5 5.5v4" />
      <path d="M11.8 19.4l2.8 2.8 5.6-5.6" />
    </>
  ),
  mist: (
    <>
      <path d="M6 11q2.5-2.6 5 0t5 0t5 0t5 0" />
      <path d="M6 16.5q2.5-2.6 5 0t5 0t5 0t5 0" />
      <path d="M6 22q2.5-2.6 5 0t5 0t5 0t5 0" />
    </>
  ),
  tab: (
    <>
      <path d="M5.5 16h15" />
      <path d="M15.5 10.5l5.5 5.5-5.5 5.5" />
      <path d="M26 9v14" />
    </>
  ),
  bubble: (
    <>
      <path d="M8.5 7.5h15a3.5 3.5 0 0 1 3.5 3.5v7.5a3.5 3.5 0 0 1-3.5 3.5h-8l-5.5 4.5v-4.5H8.5A3.5 3.5 0 0 1 5 18.5V11a3.5 3.5 0 0 1 3.5-3.5z" />
      <path d="M11.6 14.8l2.9 2.9 5.8-5.8" />
    </>
  ),
  news: (
    <>
      <rect x="5.5" y="7.5" width="21" height="17" rx="3.5" />
      <path d="M9.5 12.5h8" strokeWidth={2.8} />
      <path d="M9.5 17h13M9.5 20.6h9" strokeWidth={1.8} />
    </>
  ),
  glass: (
    <>
      <path d="M7.5 8h17L16 17.5z" />
      <path d="M16 17.5v7.5M11.5 25h9" />
      <circle cx="19.4" cy="11" r="1.5" {...dot} />
    </>
  ),
  star: (
    <>
      <path d="M16 5l2.7 8.3L27 16l-8.3 2.7L16 27l-2.7-8.3L5 16l8.3-2.7z" />
    </>
  ),
  cup: (
    <>
      <path d="M10.5 6.5h11V12a5.5 5.5 0 0 1-11 0z" />
      <path d="M10.5 8.5H7.6a3.2 3.2 0 0 0 3.3 4.6M21.5 8.5h2.9a3.2 3.2 0 0 1-3.3 4.6" strokeWidth={2} />
      <path d="M16 17.5v4.5M11 25.5h10" />
    </>
  ),
  flag: (
    <>
      <path d="M9.5 26.5V5.5" />
      <path d="M9.5 7h13l-3.2 4.5 3.2 4.5h-13" />
    </>
  ),
  wave: (
    <>
      <path d="M5 19.5q2.75-3 5.5 0t5.5 0t5.5 0t5.5 0" />
      <path d="M5 25q2.75-3 5.5 0t5.5 0t5.5 0t5.5 0" />
      <path d="M21 5.5v6M18 8.5h6" strokeWidth={2} />
      <circle cx="11" cy="10" r="1.6" {...dot} />
    </>
  ),
  clip: (
    <>
      <rect x="10" y="5" width="12" height="22" rx="3.4" />
      <path d="M14.6 12.8v6.4l5-3.2z" {...dot} />
    </>
  ),
  signal: (
    <>
      <rect x="6.5" y="9" width="10" height="17" rx="2.8" />
      <path d="M20.4 11.6a5 5 0 0 1 0 7.2M23.6 8.4a9.5 9.5 0 0 1 0 13.6" />
    </>
  ),
  grid: (
    <>
      <rect x="6.5" y="6.5" width="8" height="8" rx="2.4" />
      <rect x="17.5" y="6.5" width="8" height="8" rx="2.4" />
      <rect x="6.5" y="17.5" width="8" height="8" rx="2.4" />
      <rect x="17.5" y="17.5" width="8" height="8" rx="2.4" />
    </>
  ),
  market: (
    <>
      <path d="M5.5 22.5l6.2-6.2 4.6 3.6 10-10" />
      <path d="M20.2 9.9h6.1V16" />
    </>
  ),
  mail: (
    <>
      <rect x="5" y="8" width="22" height="16" rx="3.8" />
      <path d="M6.8 10.4l9.2 6.8 9.2-6.8" />
    </>
  ),
  branch: (
    <>
      <circle cx="10" cy="8.4" r="2.7" />
      <circle cx="10" cy="23.6" r="2.7" />
      <circle cx="22" cy="12.4" r="2.7" />
      <path d="M10 11.1v9.8" />
      <path d="M22 15.1c0 4.6-4 5.4-11.4 6.2" />
    </>
  ),
  in: (
    <>
      <path d="M9.6 14v9.5" strokeWidth={3} />
      <circle cx="9.6" cy="9.3" r="2" {...dot} />
      <path d="M15.2 23.5V14" strokeWidth={3} />
      <path d="M15.2 18.4c0-2.7 1.8-4.4 4.3-4.4s4.1 1.6 4.1 4.4v5.1" strokeWidth={3} />
    </>
  ),
  camera: (
    <>
      <rect x="6" y="6" width="20" height="20" rx="6.2" />
      <circle cx="16" cy="16" r="4.7" />
      <circle cx="21.7" cy="10.3" r="1.3" {...dot} />
    </>
  ),
};

/** The LumiOS mark: a ring of light with its source at the top right. */
export function LumiMark({ className, gradientId }: { className?: string; gradientId: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#e2367a" />
          <stop offset="1" stopColor="#ff8a3d" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="13" fill="none" stroke={`url(#${gradientId})`} strokeWidth="5" />
      <circle cx="29.5" cy="10.5" r="4.5" fill="#fff" />
    </svg>
  );
}
