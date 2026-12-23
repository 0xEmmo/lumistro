"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { CONTACTS, FEATURED, ROLE } from "@/content/concepts";
import styles from "./console.module.css";

function clickTone(muted: boolean) {
  if (muted || typeof window === "undefined") return;
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 180 + Math.random() * 40;
  gain.gain.value = 0.04;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.06);
  osc.stop(ctx.currentTime + 0.07);
  osc.onended = () => ctx.close();
}

export default function ConsoleExperience() {
  const [channel, setChannel] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [muted, setMuted] = useState(true);
  const [knob, setKnob] = useState(18);
  const [boot, setBoot] = useState(false);
  const [booting, setBooting] = useState(true);
  const [staticBurst, setStaticBurst] = useState(false);
  const seq = useRef("");
  const project = FEATURED[channel];

  const switchChannel = useCallback(
    (index: number) => {
      setChannel(index);
      setBoot(false);
      setStaticBurst(true);
      clickTone(muted);
      window.setTimeout(() => setStaticBurst(false), 220);
    },
    [muted],
  );

  useEffect(() => {
    const t = window.setTimeout(() => setBooting(false), 700);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= "1" && e.key <= "4") switchChannel(Number(e.key) - 1);
      seq.current = (seq.current + e.key.toLowerCase()).slice(-2);
      if (seq.current === "eb") setBoot(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [switchChannel]);

  const metrics = useMemo(
    () => [
      `${project.name.toUpperCase()}  CH-0${channel + 1}`,
      project.role.toUpperCase(),
      project.stack.toUpperCase(),
      mobile ? "SURFACE  MOBILE APP" : "SURFACE  WEB",
      `SCRUB  ${Math.round(knob)}`,
    ],
    [channel, knob, mobile, project],
  );

  const onKnobPointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const angle = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
      setKnob(((angle + 360) % 360) / 3.6);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <p>Emmanuel Balogun</p>
        <h1>Press play on the work.</h1>
        <p className={styles.spec}>MODEL LM-01 · FULL-STACK &amp; MOBILE</p>
        <p className={styles.role}>{ROLE}</p>
      </header>

      <div className={styles.deck}>
        <div className={styles.chassis}>
          <div className={styles.brandRow}>
            <span>LM-01</span>
            <span>LUMISTRO</span>
            <button
              type="button"
              className={styles.mute}
              aria-pressed={!muted}
              onClick={() => setMuted((v) => !v)}
              style={{ transform: `rotate(${muted ? -40 : 40}deg)` }}
            >
              {muted ? "MUTE" : "AUD"}
            </button>
          </div>

          <div className={styles.crtWrap}>
            <div className={`${styles.crt} ${booting ? styles.power : ""} ${staticBurst ? styles.burst : ""}`}>
              <div className={styles.scan} />
              {boot ? (
                <pre className={styles.readout}>
{`LM-01 BOOT
OPERATOR  EMMANUEL BALOGUN
ROLE      FULL-STACK & MOBILE APP DEVELOPER
MAIL      ${CONTACTS.email}
GITHUB    0xEmmo
STATUS    READY`}
                </pre>
              ) : (
                <>
                  <div className={styles.screenMeta}>
                    {metrics.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </div>
                  <div className={mobile ? styles.phoneScreen : styles.deskScreen}>
                    <Image
                      src={mobile ? project.mobile : project.desktop}
                      alt={`${project.name} ${mobile ? "mobile" : "desktop"} screen`}
                      width={mobile ? 390 : 1440}
                      height={mobile ? 844 : 900}
                      className={styles.shot}
                      style={{ objectPosition: `center ${knob}%` }}
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          <div className={styles.controls}>
            <div className={styles.keys}>
              {FEATURED.map((item, i) => (
                <button
                  key={item.slug}
                  type="button"
                  className={channel === i ? `${styles.key} ${styles.keyOn}` : styles.key}
                  onClick={() => switchChannel(i)}
                >
                  <i />
                  <b>{i + 1}</b>
                  <em>{item.short}</em>
                </button>
              ))}
            </div>

            <button
              type="button"
              className={styles.knob}
              aria-label="Scrub project screens"
              onPointerDown={onKnobPointer}
              style={{ transform: `rotate(${knob * 3.6}deg)` }}
            >
              <span />
            </button>

            <button
              type="button"
              className={mobile ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
              onClick={() => {
                setMobile((v) => !v);
                clickTone(muted);
              }}
            >
              <span>WEB</span>
              <i />
              <span>MOBILE</span>
            </button>
          </div>
        </div>
      </div>

      <p className={styles.hint}>Press 1–4 to switch channels · Flip WEB/MOBILE</p>
      <p className={styles.live}>
        <a href={project.live} target="_blank" rel="noreferrer">
          Open {project.name}
        </a>
        {project.prototype && (
          <a href={project.prototype} target="_blank" rel="noreferrer">
            Prototype
          </a>
        )}
      </p>
      <footer className={styles.foot}>
        <a href={`mailto:${CONTACTS.email}`}>{CONTACTS.email}</a>
        <a href={CONTACTS.github}>GitHub</a>
        <a href={CONTACTS.linkedin}>LinkedIn</a>
        <a href={CONTACTS.instagram}>Instagram</a>
      </footer>
    </div>
  );
}
