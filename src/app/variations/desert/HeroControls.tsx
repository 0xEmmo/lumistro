"use client";

import { useSyncExternalStore } from "react";
import { bus, useChannel } from "./_scene/bus";
import HuntHint from "./HuntHint";
import SoundControl from "./SoundControl";
import styles from "./desert.module.css";

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(reducedQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/**
 * The thumper prompt, the keyboard route to the same moment, and the sound switch (L1). What happens next is told by
 * the film captions (Captions.tsx), which are also the live status for screen readers.
 */
export default function HeroControls() {
  const phase = useChannel(bus.phase, "idle");
  const mode = useChannel(bus.mode, "loading");
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(reducedQuery).matches, () => false);
  if (mode !== "webgl" || reduced) return null;
  const busy = phase !== "idle";

  return (
    <div className={styles.controls} data-scene-avoid>
      <p className={styles.hint}>
        <span className={styles.fine}>Click the sand to plant a thumper.</span>
        <span className={styles.coarse}>Tap the sand to plant a thumper.</span>
      </p>
      <HuntHint />
      <div className={styles.controlRow}>
        <button type="button" className={styles.call} onClick={() => bus.call.set(bus.call.value + 1)} disabled={busy}>
          {busy ? "The worm is coming" : "Call the worm"}
        </button>
        <SoundControl placement="hero" />
      </div>
    </div>
  );
}
