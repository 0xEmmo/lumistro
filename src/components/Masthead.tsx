"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { site } from "@/content/site";
import styles from "./Masthead.module.css";

const sections = [
  { href: "/#bench", name: "Bench" },
  { href: "/#capabilities", name: "Craft" },
  { href: "/#work", name: "Work" },
  { href: "/#profile", name: "Profile" },
  { href: "/#contact", name: "Contact" },
];

function LagosClock() {
  const [time, setTime] = useState<string | null>(null);

  useEffect(() => {
    const format = () =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: site.timezone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date());

    const first = requestAnimationFrame(() => setTime(format()));
    const id = setInterval(() => setTime(format()), 30000);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(id);
    };
  }, []);

  return <span className={styles.clock}>{time ? `${time} WAT` : "--:-- WAT"}</span>;
}

export default function Masthead() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <header className={styles.bar}>
        <div className={`shell ${styles.inner}`}>
          <Link href="/#top" className={styles.identity}>
            <span className={styles.mark} aria-hidden="true" />
            <span>Lumistro</span>
          </Link>
          <nav className={styles.nav} aria-label="Sections">
            {sections.map((section) => (
              <Link key={section.href} href={section.href}>
                {section.name}
              </Link>
            ))}
          </nav>
          <div className={styles.controls}>
            <LagosClock />
            <button
              type="button"
              className={styles.jump}
              onClick={() => window.dispatchEvent(new Event("lumistro:palette"))}
            >
              Jump
            </button>
            <button type="button" className={styles.menu} onClick={() => setOpen(true)} aria-expanded={open}>
              Menu
            </button>
          </div>
        </div>
      </header>

      {open && (
        <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Menu">
          <div className={styles.sheetHead}>
            <span className="label">Index</span>
            <button type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <nav className={styles.sheetNav}>
            {sections.map((section) => (
              <Link key={section.href} href={section.href} onClick={() => setOpen(false)}>
                {section.name}
              </Link>
            ))}
          </nav>
        </div>
      )}
    </>
  );
}
