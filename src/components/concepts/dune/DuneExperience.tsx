"use client";

import { useEffect, useRef, useState } from "react";
import { CONTACTS, FEATURED, ROLE } from "@/content/concepts";
import DevicePreview from "@/components/concepts/DevicePreview";
import { createDuneWorld, type DuneHandle } from "./createDuneWorld";
import styles from "./dune.module.css";

export default function DuneExperience() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<DuneHandle | null>(null);
  const [taps, setTaps] = useState(0);
  const [open, setOpen] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let alive = true;
    createDuneWorld(canvas, (count) => {
      if (alive) setTaps(count);
    }).then((handle) => {
      if (!alive) {
        handle.dispose();
        return;
      }
      worldRef.current = handle;
    });
    return () => {
      alive = false;
      worldRef.current?.dispose();
      worldRef.current = null;
    };
  }, []);

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <canvas ref={canvasRef} className={styles.canvas} />
        <div className={styles.grain} aria-hidden="true" />
        <p className={styles.wordmark} data-wordmark="" aria-hidden="true">
          LUMISTRO
        </p>
        <h2 className={styles.srOnly}>LUMISTRO</h2>
        <header className={styles.top}>
          <p className={styles.kicker}>Emmanuel Balogun</p>
          <p className={styles.role}>{ROLE}</p>
        </header>
        <div className={styles.copy}>
          <h1>Built to outlast the storm.</h1>
          <p>
            I design, build and ship production web and mobile apps — React, Next.js, TypeScript, Node
            and Postgres, from first screen to payments and infrastructure.
          </p>
          <p className={styles.hint}>Move to stir the sand. Tap 3 times for the thumper.</p>
        </div>
        <button
          type="button"
          className={styles.thumper}
          onClick={() => worldRef.current?.summon()}
        >
          SUMMON WORM
          <span>{taps}/3</span>
        </button>
      </section>

      <section className={styles.monoliths} id="work">
        <div className={styles.sectionHead}>
          <p>Spice monoliths</p>
          <h2>Four slabs. Sand falls away. The work remains.</h2>
        </div>
        <div className={styles.slabs}>
          {FEATURED.map((project, i) => (
            <article
              key={project.slug}
              className={open === i ? `${styles.slab} ${styles.slabOpen}` : styles.slab}
              onMouseEnter={() => setOpen(i)}
              onFocus={() => setOpen(i)}
              onClick={() => setOpen(i)}
            >
              <div className={styles.slabFace}>
                <span>{project.index}</span>
                <h3>{project.name}</h3>
                <p>{project.role}</p>
              </div>
              <div className={styles.reveal}>
                <DevicePreview project={project} tone="dark" />
                <div className={styles.meta}>
                  <p>{project.summary}</p>
                  <a href={project.live} target="_blank" rel="noreferrer">
                    Open live
                  </a>
                  {project.prototype && (
                    <a href={project.prototype} target="_blank" rel="noreferrer">
                      Prototype
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
        <footer className={styles.foot}>
          <a href={`mailto:${CONTACTS.email}`}>{CONTACTS.email}</a>
          <a href={CONTACTS.github} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href={CONTACTS.linkedin} target="_blank" rel="noreferrer">
            LinkedIn
          </a>
          <a href={CONTACTS.instagram} target="_blank" rel="noreferrer">
            Instagram
          </a>
        </footer>
      </section>
    </div>
  );
}
