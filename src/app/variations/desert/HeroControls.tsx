"use client";

import { useSyncExternalStore } from "react";
import { bus, useChannel, type WormPhase } from "./_scene/bus";
import styles from "./desert.module.css";

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(reducedQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

const STATUS: Record<WormPhase, string> = {
  idle: "",
  thumping: "Thumper planted. The rhythm carries through the sand.",
  sign: "Worm sign. Watch the ridge moving in from the right.",
  erupting: "The worm breaks the surface and takes the thumper.",
  settling: "It dives back under. The spice is glowing.",
};

/** The thumper prompt, the keyboard route to the same moment, and the sound switch. */
export default function HeroControls() {
  const phase = useChannel(bus.phase, "idle");
  const mode = useChannel(bus.mode, "loading");
  const sound = useChannel(bus.sound, true);
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
  if (mode !== "webgl" || reduced) return null;
  const busy = phase !== "idle";

  return (
    <div className={styles.controls} data-scene-avoid>
      <p className={styles.hint}>
        <span className={styles.fine}>Click the sand to plant a thumper.</span>
        <span className={styles.coarse}>Tap the sand to plant a thumper.</span>
      </p>
      <div className={styles.controlRow}>
        <button type="button" className={styles.call} onClick={() => bus.call.set(bus.call.value + 1)} disabled={busy}>
          {busy ? "The worm is coming" : "Call the worm"}
        </button>
        <button type="button" className={styles.sound} aria-pressed={sound} onClick={() => bus.sound.set(!sound)}>
          <span className={styles.soundBars} data-on={sound} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Sound {sound ? "on" : "off"}
        </button>
      </div>
      <p className={styles.statusLine} aria-live="polite">
        {STATUS[phase]}
      </p>
    </div>
  );
}
