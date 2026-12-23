"use client";

import { useId, useState, type PointerEvent as ReactPointerEvent } from "react";
import { site } from "@/content/site";
import type { ClockReading } from "./clock";
import styles from "../os.module.css";

type Props = {
  clock: ClockReading | null;
  ccOpen: boolean;
  onToggleCc: () => void;
  onPullStart: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onEmail: () => void;
};

/**
 * Time on the left, the Lumi pill in the middle (it grows into an availability card) and the
 * status glyphs on the right, which open the control centre by tap or by pulling down.
 */
export default function StatusBar({ clock, ccOpen, onToggleCc, onPullStart, onEmail }: Props) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  return (
    <div className={styles.status}>
      <span className={styles.statusTime} data-pending={clock ? undefined : true}>
        {clock?.time ?? "00:00"}
      </span>

      <div className={styles.pill} data-expanded={expanded}>
        <button
          type="button"
          className={styles.pillToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className={styles.pillDot} aria-hidden="true" />
          <span>{expanded ? "Available now" : "Open to work"}</span>
        </button>
        <div id={bodyId} className={styles.pillBody} inert={!expanded}>
          <p className={styles.pillText}>{site.availability}.</p>
          <div className={styles.pillActions}>
            <button
              type="button"
              className={styles.pillAction}
              onClick={() => {
                setExpanded(false);
                onEmail();
              }}
            >
              Write an email
            </button>
            <a className={styles.pillAction} href={site.links.linkedin.href} target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
          </div>
        </div>
      </div>

      <button
        type="button"
        className={styles.statusRight}
        aria-label="Control centre"
        aria-expanded={ccOpen}
        onClick={onToggleCc}
        onPointerDown={onPullStart}
      >
        <svg width="17" height="11" viewBox="0 0 17 11" aria-hidden="true">
          <circle cx="2" cy="9" r="2" fill="currentColor" />
          <circle cx="8.5" cy="6" r="2" fill="currentColor" />
          <circle cx="15" cy="3" r="2" fill="currentColor" opacity="0.45" />
        </svg>
        <svg width="25" height="12" viewBox="0 0 25 12" aria-hidden="true">
          <rect x="0.75" y="0.75" width="21" height="10.5" rx="4.2" fill="none" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" />
          <rect x="2.6" y="2.6" width="13.5" height="6.8" rx="2.6" fill="currentColor" />
          <rect x="22.8" y="4" width="1.8" height="4" rx="0.9" fill="currentColor" opacity="0.5" />
        </svg>
      </button>
    </div>
  );
}
