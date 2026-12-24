"use client";

import { useEffect, useRef } from "react";
import { Channel, bus, useChannel } from "./_scene/bus";
import desert from "./desert.module.css";
import styles from "./sound.module.css";

/** The hero switch is on screen: the dock steps aside, so one switch shows at a time. */
const heroInView = new Channel<boolean>(false);

function toggle() {
  bus.sound.set(!bus.sound.value);
}

/**
 * The sound switch (#15, L6). Both placements read and write bus.sound, so they always agree. "hero" sits next to
 * "Call the worm"; "dock" is fixed top right, under the header row, and shows wherever the hero switch is not on
 * screen (always under reduced motion, where the hero controls are not rendered). Sound starts off: the click that
 * turns it on is the gesture the score creates its AudioContext in.
 */
export default function SoundControl({ placement }: { placement: "hero" | "dock" }) {
  const on = useChannel(bus.sound, false);
  const mode = useChannel(bus.mode, "loading");
  const section = useChannel(bus.section, "hero");
  const heroShown = useChannel(heroInView, false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (placement !== "hero" || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => heroInView.set(entries[entries.length - 1].isIntersecting), {
      threshold: 0.5,
    });
    io.observe(el);
    return () => {
      io.disconnect();
      heroInView.set(false);
    };
  }, [placement]);

  if (placement === "hero") {
    return (
      <button ref={ref} type="button" className={desert.sound} aria-pressed={on} onClick={toggle}>
        <span className={desert.soundBars} data-on={on} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        Sound
        <span className={styles.state} aria-hidden="true">
          {on ? "on" : "off"}
        </span>
      </button>
    );
  }

  // Nothing to switch until the scene runs (and nothing at all in the no-WebGL fallback).
  const hidden = (mode !== "webgl" && mode !== "static") || (heroShown && section === "hero");
  return (
    <div className={styles.dock} data-hidden={hidden}>
      <button type="button" className={styles.button} aria-pressed={on} aria-label="Sound" onClick={toggle}>
        <span className={styles.label} aria-hidden="true">
          {on ? "Sound on" : "Sound off"}
        </span>
        <span className={styles.orb} aria-hidden="true">
          <svg className={styles.glyph} viewBox="0 0 24 24" focusable="false" data-on={on}>
            <path className={styles.speaker} d="M3.5 9.4h3.3L11.2 6v12l-4.4-3.4H3.5z" />
            <path className={styles.wave} d="M14.4 9.3a3.9 3.9 0 0 1 0 5.4" />
            <path className={`${styles.wave} ${styles.far}`} d="M16.9 7a7.2 7.2 0 0 1 0 10" />
            <path className={styles.mute} d="M15 9.6l4.8 4.8M19.8 9.6L15 14.4" />
          </svg>
        </span>
      </button>
    </div>
  );
}
