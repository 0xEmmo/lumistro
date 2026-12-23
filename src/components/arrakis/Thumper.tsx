"use client";

import { engine } from "@/lib/arrakis/engine";
import { playThump, unlockAudio } from "@/lib/arrakis/audio";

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
      <span className="thumper-shadow" />
      <span className="thumper-stake">
        <span className="thumper-cap" />
        <span className="thumper-shaft" />
        <span className="thumper-collar" />
        <span className="thumper-piston" />
        <span className="thumper-foot" />
      </span>
      <span className="thumper-label">THUMPER</span>
    </button>
  );
}
