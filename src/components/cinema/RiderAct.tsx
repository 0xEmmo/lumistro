"use client";

import { useEffect, useRef, useState } from "react";
import { site } from "@/content/site";
import styles from "./cinema.module.css";

export default function RiderAct() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    videoRef.current?.play().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(site.email);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className={styles.rider} id="contact" aria-label="The rider">
      <video
        ref={videoRef}
        className={styles.riderVideo}
        poster="/dune/dune-worm-rider-poster.jpg"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        data-act-ride=""
      >
        <source src="/dune/dune-worm-rider.mp4" type="video/mp4" />
      </video>
      <div className={styles.riderScrim} />
      <div className={styles.riderInner}>
        <p className={styles.actLabel}>Act IV — The rider</p>
        <h2 className={styles.riderTitle}>Ready to build?</h2>
        <div className={styles.contactRow}>
          <button type="button" className={styles.emailBtn} onClick={copyEmail}>
            {copied ? "Copied" : site.email}
          </button>
          <a className={styles.contactLink} href={site.links.github} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a className={styles.contactLink} href={site.links.linkedin} target="_blank" rel="noreferrer">
            LinkedIn
          </a>
          <a
            className={styles.contactLink}
            href={site.links.instagram}
            target="_blank"
            rel="noreferrer"
          >
            Instagram
          </a>
        </div>
        <p className={styles.footerNote}>
          {site.name} · {site.studio} · {site.role}
        </p>
      </div>
    </section>
  );
}
