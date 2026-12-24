"use client";

import { useSyncExternalStore } from "react";
import { bus, useChannel } from "../../_scene/bus";
import { huntPhase, type HuntPhase } from "../../_scene/lanes/ground/state";
import styles from "../../ground.module.css";

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(reducedQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

type Line = string | { fine: string; coarse: string };

const LINES: Record<HuntPhase, Line> = {
  idle: {
    fine: "Cross the sand at a steady pace to draw something up. Drag to dig.",
    coarse: "Swipe the sand at a steady pace to draw something up. Hold to dig.",
  },
  listening: "Keep that pace. Something below is listening.",
  hunting: "It is following you. Keep the pace, or stop to lose it.",
  near: "It is almost under you.",
  lost: "It lost the rhythm and sank away.",
  caught: "It found you.",
};

/** The hunt hint (#3): one line in the hero that says how to call the worm with a rhythm, and what it is doing. */
export default function HuntHint() {
  const mode = useChannel(bus.mode, "loading");
  const section = useChannel(bus.section, "hero");
  const worm = useChannel(bus.phase, "idle");
  const phase = useChannel(huntPhase, "idle");
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
  if (mode !== "webgl" || reduced) return null;
  const line = LINES[phase];
  // The attack, including the one a hunt calls up, has its own captions: step aside.
  const hidden = section !== "hero" || worm !== "idle";
  return (
    <p key={phase} className={styles.hint} data-phase={phase} data-hidden={hidden ? "" : undefined}>
      {typeof line === "string" ? (
        line
      ) : (
        <>
          <span className={styles.fine}>{line.fine}</span>
          <span className={styles.coarse}>{line.coarse}</span>
        </>
      )}
      <span className={styles.beats} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </p>
  );
}
