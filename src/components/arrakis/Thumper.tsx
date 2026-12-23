"use client";

import { engine } from "@/lib/arrakis/engine";
import { playThump, unlockAudio } from "@/lib/arrakis/audio";

const TICKS = Array.from({ length: 48 }, (_, index) => {
  const angle = (index / 48) * Math.PI * 2 - Math.PI / 2;
  const major = index % 6 === 0;
  const inner = major ? 45.5 : 48.4;
  const outer = 53.2;
  return {
    major,
    x1: 60 + Math.cos(angle) * inner,
    y1: 60 + Math.sin(angle) * inner,
    x2: 60 + Math.cos(angle) * outer,
    y2: 60 + Math.sin(angle) * outer,
  };
});

export async function strikeAt(clientX: number, clientY: number) {
  await unlockAudio();
  playThump();
  const x = clientX / window.innerWidth;
  const y = clientY / window.innerHeight;
  engine.strike(x, y);
}

export default function Thumper() {
  return (
    <button
      type="button"
      className="thumper"
      data-thumper="true"
      aria-label="Strike the thumper"
      onClick={async (event) => {
        event.stopPropagation();
        const button = event.currentTarget;
        const rect = button.getBoundingClientRect();
        button.classList.remove("is-striking");
        void button.offsetWidth;
        button.classList.add("is-striking");
        await strikeAt(rect.left + rect.width / 2, rect.top + rect.height * 0.72);
      }}
    >
      <svg className="thumper-svg" viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <circle className="thumper-ring thumper-ring-soft" cx="60" cy="60" r="56" />
        <circle className="thumper-ring" cx="60" cy="60" r="53.2" />
        <circle className="thumper-ring thumper-ring-soft" cx="60" cy="60" r="44.5" />
        <circle className="thumper-ring" cx="60" cy="60" r="36.5" />
        {TICKS.map((tick, index) => (
          <line
            key={index}
            className={`thumper-tick ${tick.major ? "thumper-tick-major" : ""}`}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
          />
        ))}
        <g className="thumper-plunger">
          <line className="thumper-plunger-core" x1="60" y1="34" x2="60" y2="78" />
          <line x1="52" y1="34" x2="68" y2="34" />
          <line x1="54.5" y1="52" x2="65.5" y2="52" />
          <rect x="56.2" y="62" width="7.6" height="14" rx="0.6" />
          <line x1="48" y1="80.5" x2="72" y2="80.5" />
        </g>
        <circle className="thumper-pulse" cx="60" cy="60" r="40" />
      </svg>
      <span className="thumper-label">THUMPER</span>
    </button>
  );
}
