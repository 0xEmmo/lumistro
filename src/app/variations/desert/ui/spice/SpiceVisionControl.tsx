"use client";

import { useEffect, useId, useRef, useState } from "react";
import { capabilities, experience } from "@/content/site";
import { bus, events, useChannel } from "../../_scene/bus";
import { stackWords } from "../../_scene/lanes/spice/words";
import styles from "../../spice.module.css";

/** The stack the spice vision layer writes into the dunes, published on the control for the scene to read. */
const WORDS = JSON.stringify(stackWords(experience.stack, capabilities));

/** Space on these keeps its own meaning (typing, pressing a button); everywhere else it holds spice vision. */
const keepsSpace = (t: EventTarget | null, self: HTMLElement | null) => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName || el === self) return false;
  if (el.isContentEditable) return true;
  if (/^(INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY|VIDEO|AUDIO)$/.test(el.tagName)) return true;
  const role = el.getAttribute("role");
  return !!role && /^(button|checkbox|switch|menuitem|tab|option|slider|textbox|combobox|radio|spinbutton)$/.test(role);
};

/**
 * "Hold for spice vision" (#6): press and hold (mouse, pen or finger), hold Space anywhere, or focus it and hold
 * Space or Enter. Writes bus.spiceHold; the ring shows the trance as it rises.
 */
export default function SpiceVisionControl({ className }: { className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const mode = useChannel(bus.mode, "loading");
  const zone = useChannel(bus.section, "hero");
  const [pointerHeld, setPointerHeld] = useState(false);
  const [keyHeld, setKeyHeld] = useState(false);
  const [sceneOn, setSceneOn] = useState(false);
  const held = pointerHeld || keyHeld;

  useEffect(() => {
    bus.spiceHold.set(held);
  }, [held]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (keepsSpace(e.target, ref.current)) return;
      e.preventDefault();
      if (!e.repeat) setKeyHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setKeyHeld(false);
    };
    const reset = () => {
      setKeyHeld(false);
      setPointerHeld(false);
    };
    const offOn = events.on("spiceVisionOn", () => setSceneOn(true));
    const offOff = events.on("spiceVisionOff", () => setSceneOn(false));
    const offTrance = bus.trance.subscribe((v) => ref.current?.style.setProperty("--trance", v.toFixed(3)));
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", reset);
      offOn();
      offOff();
      offTrance();
      bus.spiceHold.set(false);
    };
  }, []);

  if (mode !== "webgl" && mode !== "static") return null;
  const pressed = held || sceneOn;

  return (
    <div className={`${styles.dock} ${className ?? ""}`} data-spice-words={WORDS} data-intro={mode === "webgl"} data-zone={zone}>
      <button
        ref={ref}
        type="button"
        className={styles.hold}
        aria-pressed={pressed}
        aria-describedby={hintId}
        data-held={pressed}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* the pointer is already gone: the hold still ends on pointerup */
          }
          setPointerHeld(true);
        }}
        onPointerUp={() => setPointerHeld(false)}
        onPointerCancel={() => setPointerHeld(false)}
        onLostPointerCapture={() => setPointerHeld(false)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (!e.repeat) setKeyHeld(true);
          }
        }}
        onKeyUp={(e) => {
          if (e.key === "Enter") setKeyHeld(false);
        }}
        onClick={(e) => e.preventDefault()}
      >
        <span className={styles.label}>Hold for spice vision</span>
        <span className={styles.orb} aria-hidden="true">
          <span className={styles.ring} />
          <svg className={styles.glyph} viewBox="0 0 32 32" focusable="false">
            <path d="M3.5 16c3.4-5.3 7.6-8 12.5-8s9.1 2.7 12.5 8c-3.4 5.3-7.6 8-12.5 8s-9.1-2.7-12.5-8z" />
            <circle cx="16" cy="16" r="4.4" />
            <circle className={styles.pupil} cx="16" cy="16" r="1.6" />
            <circle className={styles.mote} cx="25.5" cy="7" r="1.1" />
            <circle className={styles.mote} cx="6.8" cy="25.2" r="0.8" />
          </svg>
        </span>
      </button>
      <span id={hintId} className={styles.hint}>
        Or hold <kbd>Space</kbd>
      </span>
    </div>
  );
}
