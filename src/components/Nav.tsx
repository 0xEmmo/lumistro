"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { site } from "@/content/site";
import { getLenis, scrollToTarget } from "@/lib/motion";
import LagosTime from "./LagosTime";
import styles from "./Nav.module.css";

const sections = [
  { id: "now", label: "Now" },
  { id: "work", label: "Work" },
  { id: "about", label: "About" },
  { id: "contact", label: "Contact" },
];

export default function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const onHome = pathname === "/";

  useEffect(() => {
    const lenis = getLenis();
    if (open) lenis?.stop();
    else lenis?.start();
    document.documentElement.style.overflow = open ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (e: React.MouseEvent, id: string) => {
    setOpen(false);
    const el = document.getElementById(id);
    if (!el) return; // another page: let the link navigate to /#id
    e.preventDefault();
    scrollToTarget(el);
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <>
    <header className={styles.nav} style={{ viewTransitionName: "site-nav" }} data-open={open || undefined}>
      <Link
        href="/"
        className={styles.mark}
        transitionTypes={onHome ? undefined : ["nav-back"]}
        onClick={(e) => {
          setOpen(false);
          if (onHome) {
            e.preventDefault();
            scrollToTarget(0);
          }
        }}
      >
        <span className={styles.dot} aria-hidden="true" />
        {site.name}
      </Link>

      <nav aria-label="Sections" className={styles.links}>
        {sections.map((s) => (
          <Link key={s.id} href={`/#${s.id}`} onClick={(e) => go(e, s.id)} className={styles.link}>
            {s.label}
          </Link>
        ))}
      </nav>

      <p className={styles.time}>
        <LagosTime />
      </p>

      <button
        type="button"
        className={styles.menuButton}
        aria-expanded={open}
        aria-controls="menu"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Close" : "Menu"}
      </button>
    </header>

      <div id="menu" className={styles.sheet} hidden={!open}>
        <nav aria-label="Sections" className={styles.sheetLinks}>
          {sections.map((s, i) => (
            <Link
              key={s.id}
              href={`/#${s.id}`}
              onClick={(e) => go(e, s.id)}
              className={`display ${styles.sheetLink}`}
              style={{ "--i": i } as React.CSSProperties}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <div className={styles.sheetFoot}>
          <a href={`mailto:${site.email}`}>{site.email}</a>
          <p>
            <LagosTime />
          </p>
        </div>
      </div>
    </>
  );
}
