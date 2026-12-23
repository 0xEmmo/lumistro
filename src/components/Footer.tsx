"use client";

import { useEffect, useRef, useState } from "react";
import { site } from "@/content/site";
import { scrollToTarget } from "@/lib/motion";
import LagosTime from "./LagosTime";
import styles from "./Footer.module.css";

/** The address widens under the pointer, like type caught in a passing beam. */
function Email() {
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const chars = Array.from(el.querySelectorAll<HTMLElement>("[data-c]"));
    let raf = 0;
    const apply = (x: number | null) => {
      for (const c of chars) {
        if (x === null) {
          c.style.removeProperty("--wdth");
          continue;
        }
        const r = c.getBoundingClientRect();
        const d = Math.abs(x - (r.left + r.width / 2));
        const t = Math.max(0, 1 - d / 220);
        c.style.setProperty("--wdth", String(58 + t * t * 62));
      }
    };
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => apply(e.clientX));
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      apply(null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <a ref={ref} href={`mailto:${site.email}`} className={`display ${styles.email}`} data-cursor="Write" aria-label={`Email ${site.email}`}>
      {site.email.split("").map((ch, i) => (
        <span key={i} data-c="" aria-hidden="true">
          {ch}
        </span>
      ))}
    </a>
  );
}

export default function Footer() {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(site.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.location.href = `mailto:${site.email}`;
    }
  };

  const links = Object.values(site.links);

  return (
    <footer id="contact" className={styles.footer} aria-labelledby="contact-title">
      <div className={styles.glow} aria-hidden="true" />
      <h2 id="contact-title" className={styles.lead}>
        Building something for the web or for phones, or need one more developer on the team? Write to me.
      </h2>

      <Email />

      <div className={styles.actions}>
        <button type="button" onClick={copy} className={styles.copy} aria-live="polite">
          {copied ? "Copied to clipboard" : "Copy email address"}
        </button>
        <ul className={styles.socials}>
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} target="_blank" rel="noreferrer me" className={styles.social}>
                <span className={styles.socialLabel}>{l.label}</span>
                <span className={styles.socialHandle}>{l.handle}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.bar}>
        <p>© {new Date().getFullYear()} {site.name}</p>
        <p>
          <LagosTime />
        </p>
        <p className={styles.colophon}>Set in Anybody and Literata. Built with Next.js.</p>
        <button type="button" className={styles.top} onClick={() => scrollToTarget(0)}>
          Back to top
        </button>
      </div>
    </footer>
  );
}
