"use client";

import { bus, useChannel } from "./_scene/bus";
import styles from "./desert.module.css";

/** The title steps back while the worm is up, then returns. */
export default function TitleFade({ children }: { children: React.ReactNode }) {
  const phase = useChannel(bus.phase, "idle");
  return (
    <div className={styles.title} data-phase={phase}>
      {children}
    </div>
  );
}
