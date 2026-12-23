"use client";

import { useEffect, useState } from "react";
import { engine } from "@/lib/arrakis/engine";
import { setMuted, unlockAudio } from "@/lib/arrakis/audio";
import { site } from "@/content/site";

const links = [
  { href: "#work", label: "Work" },
  { href: "#archive", label: "Archive" },
  { href: "#stack", label: "Stack" },
  { href: "#contact", label: "Contact" },
];

export default function Nav() {
  const [muted, setMutedState] = useState(false);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`nav ${scrolled ? "is-scrolled" : ""}`}>
      <a className="nav-brand" href="#top">
        <span>ARRAKIS</span>
        <span className="nav-slash">{"//"}</span>
        <span>{site.studio.toUpperCase()}</span>
      </a>
      <nav className={`nav-links ${open ? "is-open" : ""}`} aria-label="Primary">
        {links.map((link) => (
          <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
            {link.label}
          </a>
        ))}
      </nav>
      <div className="nav-tools">
        <button
          type="button"
          className="mute-btn"
          data-mute="true"
          aria-pressed={muted}
          onClick={async () => {
            await unlockAudio();
            const next = !muted;
            setMuted(next);
            engine.setMuted(next);
            setMutedState(next);
          }}
        >
          {muted ? "Sound off" : "Sound on"}
        </button>
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={open}
          aria-label="Menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>
    </header>
  );
}
