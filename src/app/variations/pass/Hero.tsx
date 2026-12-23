"use client";

import { useEffect, useRef, useState } from "react";
import type { BadgeFace, BadgeScene } from "./_scene/badge";
import {
  type BadgeCopy,
  drawBack,
  drawFront,
  ensureFonts,
} from "./_scene/textures";
import GiantWords from "./GiantWords";
import styles from "./pass.module.css";

type Props = {
  name: string;
  role: string;
  current: { role: string; company: string; employer: string; href: string };
  availability: string;
  email: string;
  links: { label: string; href: string }[];
  copy: BadgeCopy;
  strap: { name: string; role: string };
};

type Mode = "loading" | "webgl" | "fallback";

export default function Hero({
  name,
  role,
  current,
  availability,
  email,
  links,
  copy,
  strap,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BadgeScene | null>(null);
  const [mode, setMode] = useState<Mode>("loading");
  const [face, setFace] = useState<BadgeFace>("front");
  // The scene is rebuilt only when the printed text changes, not when a re-render hands over
  // equal props as new objects (as a dev refresh does).
  const print = JSON.stringify({ copy, strap });

  useEffect(() => {
    const stage = stageRef.current;
    const handle = handleRef.current;
    if (!stage || !handle) return;
    let cancelled = false;
    let scene: BadgeScene | null = null;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    import("./_scene/badge")
      .then(({ BadgeScene }) => {
        if (cancelled) return;
        if (!BadgeScene.supported()) {
          setMode("fallback");
          return;
        }
        const text = JSON.parse(print) as { copy: BadgeCopy; strap: Props["strap"] };
        scene = new BadgeScene({
          container: stage,
          handle,
          family: getComputedStyle(stage).fontFamily,
          copy: text.copy,
          strapText: text.strap,
          reducedMotion,
          onFace: setFace,
          onReady: () => setMode("webgl"),
        });
        sceneRef.current = scene;
      })
      .catch(() => {
        if (!cancelled) setMode("fallback");
      });
    return () => {
      cancelled = true;
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [print]);

  const flip = () => {
    if (mode === "webgl") sceneRef.current?.flip();
    else setFace((f) => (f === "front" ? "back" : "front"));
  };

  return (
    <section className={styles.hero} aria-labelledby="hero-name">
      <GiantWords />

      <div className={styles.heroCopy}>
        <div className={styles.heroTop}>
          <h1 id="hero-name" className={styles.heroName}>
            {name}
          </h1>
          <p className={styles.heroRole}>{role}</p>
          <p className={styles.heroMeta}>
            {current.role} at{" "}
            <a
              href={current.href}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.inlineLink}
            >
              {current.company}
            </a>
            , {current.employer}
          </p>
          <p className={`${styles.heroMeta} ${styles.heroStatus}`}>
            <span className={styles.statusDot} aria-hidden="true" />
            {availability}
          </p>
        </div>

        <div className={styles.heroBottom}>
          <div className={styles.heroContact}>
            <a className={styles.heroEmail} href={`mailto:${email}`}>
              {email}
            </a>
            <ul className={styles.heroLinks}>
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.heroHint}>
            <p>
              {mode === "fallback"
                ? "Turn the badge over for the QR code."
                : "Drag the badge. Flick it to spin it."}
            </p>
            <button
              type="button"
              className={styles.flip}
              onClick={flip}
              disabled={mode === "loading"}
            >
              {face === "front" ? "Show the back" : "Show the front"}
            </button>
          </div>
        </div>
      </div>

      <div ref={stageRef} className={styles.stage}>
        <div
          ref={handleRef}
          className={styles.handle}
          role="button"
          tabIndex={mode === "webgl" ? 0 : -1}
          hidden={mode !== "webgl"}
          aria-label={`ID badge for ${name}. Drag it to swing it, use the arrow keys to nudge it, or press Enter to turn it over.`}
          data-dragging="false"
        />
        {mode === "fallback" && <FallbackBadge copy={copy} face={face} />}
      </div>
      <p className={styles.sr} aria-live="polite">
        {face === "back"
          ? "The back of the badge shows a QR code that opens this portfolio, and the contact details."
          : ""}
      </p>
    </section>
  );
}

/** Without WebGL: the same printed faces on a CSS card that sways and turns over. */
function FallbackBadge({ copy, face }: { copy: BadgeCopy; face: BadgeFace }) {
  const frontRef = useRef<HTMLCanvasElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const front = frontRef.current;
    const back = backRef.current;
    if (!front || !back) return;
    let cancelled = false;
    const family = getComputedStyle(front).fontFamily;
    ensureFonts(family).then(() => {
      if (cancelled) return;
      drawFront(front, family, copy, true);
      drawBack(back, family, copy);
    });
    return () => {
      cancelled = true;
    };
  }, [copy]);

  return (
    <div className={styles.fallback}>
      <span className={styles.fallbackStrap} aria-hidden="true" />
      <div className={styles.fallbackCard} data-face={face}>
        <canvas
          ref={frontRef}
          className={styles.fallbackFace}
          aria-hidden="true"
        />
        <canvas
          ref={backRef}
          className={`${styles.fallbackFace} ${styles.fallbackBack}`}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
