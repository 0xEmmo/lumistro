"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./pass.module.css";

type Props = {
  name: string;
  email: string;
  availability: string;
  links: { label: string; handle: string; href: string }[];
};

export default function Contact({ name, email, availability, links }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section id="contact" className={styles.contact} aria-labelledby="contact-title">
      <div className={styles.contactGrid}>
        <div className={styles.contactMain}>
          <h2 id="contact-title" className={styles.sectionTitle}>
            Contact
          </h2>
          <p className={styles.contactLead}>{availability}. Email is the quickest way to reach me.</p>
          <a className={styles.bigEmail} href={`mailto:${email}`}>
            {email}
          </a>
          <div className={styles.contactActions}>
            <button type="button" className={styles.copy} onClick={copy}>
              {copied ? "Copied" : "Copy email"}
            </button>
            <ul className={styles.contactLinks}>
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    <span className={styles.contactLinkLabel}>{link.label}</span>
                    <span className={styles.contactLinkHandle}>{link.handle}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <p className={styles.sr} aria-live="polite">
            {copied ? "Email address copied" : ""}
          </p>
        </div>
        <Ticket />
      </div>
      <footer className={styles.footer}>
        <p>© 2026 {name}</p>
        <a href="#top" className={styles.inlineLink}>
          Back to the top
        </a>
      </footer>
    </section>
  );
}

type StubState = "attached" | "torn" | "gone";

/** A ticket whose stub tears off along the perforation when dragged far enough. */
function Ticket() {
  const stubRef = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<StubState>("attached");
  const [serial, setSerial] = useState(1);

  useEffect(() => {
    const stub = stubRef.current;
    if (!stub || state !== "attached") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let start: { x: number; y: number; id: number } | null = null;
    let torn = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let vx = 0;
    let vy = 0;
    let raf = 0;

    const fall = (x: number, y: number, rot: number) => {
      if (reduced) {
        setState("gone");
        return;
      }
      let px = x;
      let py = y;
      let r = rot;
      let fvx = vx;
      let fvy = Math.min(vy, 400);
      const spin = vx * 0.08 + 120;
      let last = performance.now();
      const startT = last;
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        fvy += 2600 * dt;
        fvx *= 0.995;
        px += fvx * dt;
        py += fvy * dt;
        r += spin * dt;
        stub.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) rotate(${r.toFixed(1)}deg)`;
        stub.style.opacity = String(Math.max(0, 1 - (now - startT) / 1100));
        if (now - startT < 1100) raf = requestAnimationFrame(step);
        else setState("gone");
      };
      raf = requestAnimationFrame(step);
    };

    const onDown = (event: PointerEvent) => {
      if (event.button > 0) return;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      moved = false;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = event.timeStamp;
      try {
        stub.setPointerCapture(event.pointerId);
      } catch {
        /* best effort */
      }
      stub.dataset.dragging = "true";
    };
    const onMove = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const dtp = Math.max(8, event.timeStamp - lastT);
      vx = ((event.clientX - lastX) / dtp) * 1000;
      vy = ((event.clientY - lastY) / dtp) * 1000;
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = event.timeStamp;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) moved = true;
      if (!torn && d > 110) {
        torn = true;
        setState("torn");
      }
      if (torn) {
        stub.style.transform = `translate(${dx}px, ${dy}px) rotate(${(dx * 0.12).toFixed(1)}deg)`;
      } else {
        const k = 0.35;
        stub.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px) rotate(${(dy * 0.05).toFixed(1)}deg)`;
        stub.style.setProperty("--strain", Math.min(1, d / 110).toFixed(2));
      }
    };
    const onUp = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      start = null;
      stub.dataset.dragging = "false";
      if (torn) {
        fall(dx, dy, dx * 0.12);
      } else {
        stub.style.transform = "";
        stub.style.setProperty("--strain", "0");
      }
    };
    const onClick = () => {
      // Keyboard and plain clicks tear it off in one go.
      if (moved || torn) return;
      torn = true;
      setState("torn");
      vx = 260;
      vy = -200;
      fall(0, 0, 0);
    };

    stub.addEventListener("pointerdown", onDown);
    stub.addEventListener("pointermove", onMove);
    stub.addEventListener("pointerup", onUp);
    stub.addEventListener("pointercancel", onUp);
    stub.addEventListener("click", onClick);
    return () => {
      cancelAnimationFrame(raf);
      stub.removeEventListener("pointerdown", onDown);
      stub.removeEventListener("pointermove", onMove);
      stub.removeEventListener("pointerup", onUp);
      stub.removeEventListener("pointercancel", onUp);
      stub.removeEventListener("click", onClick);
    };
  }, [state]);

  // A fresh stub prints a moment after the last one is gone.
  useEffect(() => {
    if (state !== "gone") return;
    const id = window.setTimeout(() => {
      setSerial((n) => n + 1);
      setState("attached");
    }, 1800);
    return () => window.clearTimeout(id);
  }, [state]);

  const number = `No. ${String(serial).padStart(4, "0")}`;

  return (
    <div className={styles.ticketWrap}>
      <div className={styles.passTicket} data-state={state}>
        <div className={styles.passMain}>
          <p className={styles.passKicker}>Admit one</p>
          <p className={styles.passTitle}>An introductory call</p>
          <p className={styles.passFine}>About a full-stack or mobile role. Any weekday, Lagos time (GMT+1).</p>
        </div>
        <div className={styles.passSlot}>
          {state !== "gone" ? (
            <button
              key={serial}
              ref={stubRef}
              type="button"
              className={styles.passStub}
              data-state={state}
              data-dragging="false"
              aria-label={`Tear off ticket stub ${number}`}
            >
              <span className={styles.passStubNo}>{number}</span>
              <span className={styles.passStubHint}>Tear here</span>
            </button>
          ) : (
            <p className={styles.passKept}>Stub kept. Quote {number} when you write.</p>
          )}
        </div>
      </div>
    </div>
  );
}
