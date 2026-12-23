"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, type MouseEvent, type PointerEvent, type FocusEvent, useEffect, useRef, useState } from "react";
import Star from "./Star";
import styles from "./pass.module.css";

export type LineupItem = {
  slug: string;
  name: string;
  tagline: string;
  year: string;
  image?: { src: string; width: number; height: number; alt: string };
  live?: string;
};

type Engine = { showAt: (x: number, y: number) => void; showBy: (rect: DOMRect) => void; hide: () => void };

/**
 * The work as a festival line-up. With a mouse, a ticket carrying the project's screenshot
 * follows the pointer; with the keyboard it sits beside the focused name. On touch, a tap
 * opens the project in place, with links to the case study and the live site.
 */
export default function Lineup({ tiers, others }: { tiers: LineupItem[][]; others: LineupItem[] }) {
  const [preview, setPreview] = useState<LineupItem | null>(null);
  const [shown, setShown] = useState<LineupItem | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const ticketRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const inputRef = useRef<"mouse" | "touch" | "keyboard">("mouse");
  const all = [...tiers.flat(), ...others];

  useEffect(() => {
    const ticket = ticketRef.current;
    if (!ticket) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let targetX = 0;
    let targetY = 0;
    let rect: DOMRect | null = null;
    let x = 0;
    let y = 0;
    let vx = 0;
    let vy = 0;
    let tilt = 0;
    let visible = false;
    let snap = true;
    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const w = ticket.offsetWidth;
      const h = ticket.offsetHeight;
      let gx = rect ? rect.right + 18 : targetX + 26;
      let gy = rect ? rect.top + rect.height / 2 - h / 2 : targetY + 22;
      if (gx + w > window.innerWidth - 12) gx = rect ? rect.left - w - 18 : targetX - w - 30;
      gx = Math.max(12, gx);
      gy = Math.max(12, Math.min(window.innerHeight - h - 12, gy));
      if (snap || reduced) {
        x = gx;
        y = gy;
        vx = 0;
        vy = 0;
        snap = false;
      } else {
        vx += ((gx - x) * 240 - vx * 24) * dt;
        vy += ((gy - y) * 240 - vy * 24) * dt;
        x += vx * dt;
        y += vy * dt;
      }
      const goal = reduced ? 0 : Math.max(-12, Math.min(12, vx * 0.011));
      tilt += (goal - tilt) * 0.2;
      ticket.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;
      const settled = Math.abs(gx - x) < 0.3 && Math.abs(gy - y) < 0.3 && Math.abs(tilt - goal) < 0.05;
      if (visible && !settled) raf = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };
    const onMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType === "touch") return;
      targetX = event.clientX;
      targetY = event.clientY;
      if (visible && !rect) wake();
    };
    engineRef.current = {
      showAt(px, py) {
        rect = null;
        targetX = px;
        targetY = py;
        if (!visible) snap = true;
        visible = true;
        wake();
      },
      showBy(r) {
        rect = r;
        if (!visible) snap = true;
        visible = true;
        wake();
      },
      hide() {
        visible = false;
      },
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      engineRef.current = null;
    };
  }, []);

  const enter = (item: LineupItem) => (event: PointerEvent<HTMLAnchorElement>) => {
    if (event.pointerType === "touch") return;
    setPreview(item);
    setShown(item);
    setArmed(true);
    engineRef.current?.showAt(event.clientX, event.clientY);
  };
  const leave = () => {
    setPreview(null);
    engineRef.current?.hide();
  };
  const focus = (item: LineupItem) => (event: FocusEvent<HTMLAnchorElement>) => {
    if (inputRef.current !== "keyboard") return;
    setPreview(item);
    setShown(item);
    setArmed(true);
    engineRef.current?.showBy(event.currentTarget.getBoundingClientRect());
  };
  const click = (item: LineupItem) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (inputRef.current !== "touch") return;
    event.preventDefault();
    setOpen((current) => (current === item.slug ? null : item.slug));
  };

  const name = (item: LineupItem, className: string) => (
    <Link
      href={`/work/${item.slug}`}
      className={className}
      data-active={preview?.slug === item.slug || open === item.slug}
      onPointerDown={(event) => {
        inputRef.current = event.pointerType === "touch" ? "touch" : "mouse";
      }}
      onKeyDown={() => {
        inputRef.current = "keyboard";
      }}
      onPointerEnter={enter(item)}
      onPointerLeave={leave}
      onFocus={focus(item)}
      onBlur={leave}
      onClick={click(item)}
    >
      {item.name}
    </Link>
  );

  const openOther = others.find((item) => item.slug === open);

  return (
    <div
      className={styles.poster}
      onKeyDownCapture={() => {
        inputRef.current = "keyboard";
      }}
    >
      {tiers.map((tier, t) => {
        const openItem = tier.find((item) => item.slug === open);
        return (
          <Fragment key={t}>
            <ul className={`${styles.tier} ${styles[`tier${t + 1}`]}`}>
              {tier.map((item, i) => (
                <li key={item.slug} className={styles.act}>
                  {i > 0 && <Star className={styles.star} />}
                  {name(item, styles.actLink)}
                </li>
              ))}
            </ul>
            {openItem && <Detail item={openItem} onClose={() => setOpen(null)} />}
          </Fragment>
        );
      })}

      <div className={styles.also}>
        <h3 className={styles.alsoTitle}>Also built</h3>
        <ul className={styles.alsoList}>
          {others.map((item) => (
            <li key={item.slug}>{name(item, styles.alsoLink)}</li>
          ))}
        </ul>
        {openOther && <Detail item={openOther} onClose={() => setOpen(null)} />}
      </div>

      <div ref={ticketRef} className={styles.ticket} data-show={preview !== null} aria-hidden="true">
        <div className={styles.ticketCard}>
          <div className={styles.ticketMain}>
            <div className={styles.ticketImage}>
              {armed &&
                all.map((item) =>
                  item.image ? (
                    <Image
                      key={item.slug}
                      src={item.image.src}
                      alt=""
                      width={item.image.width}
                      height={item.image.height}
                      sizes="340px"
                      loading="eager"
                      className={styles.ticketShot}
                      data-active={shown?.slug === item.slug}
                    />
                  ) : null,
                )}
              {shown && !shown.image && <p className={styles.ticketBlank}>{shown.name}</p>}
            </div>
            <div className={styles.ticketInfo}>
              <p className={styles.ticketName}>{shown?.name}</p>
              <p className={styles.ticketTagline}>{shown?.tagline}</p>
            </div>
          </div>
          <div className={styles.ticketStub}>
            <span>{shown ? `${shown.year} case study` : ""}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Detail({ item, onClose }: { item: LineupItem; onClose: () => void }) {
  return (
    <div className={styles.detail} role="region" aria-label={item.name}>
      {item.image && (
        <Image
          src={item.image.src}
          alt={item.image.alt}
          width={item.image.width}
          height={item.image.height}
          sizes="(max-width: 720px) 92vw, 560px"
          className={styles.detailImage}
        />
      )}
      <div className={styles.detailBody}>
        <p className={styles.detailName}>{item.name}</p>
        <p className={styles.detailText}>{item.tagline}</p>
        <div className={styles.detailLinks}>
          <Link href={`/work/${item.slug}`} className={styles.button}>
            Read the case study
          </Link>
          {item.live && (
            <a href={item.live} target="_blank" rel="noopener noreferrer" className={`${styles.button} ${styles.buttonGhost}`}>
              Open the live site
            </a>
          )}
          <button type="button" className={styles.detailClose} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
