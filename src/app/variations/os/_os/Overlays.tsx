"use client";

import Link from "next/link";
import { useState, type RefObject } from "react";
import { site, experience } from "@/content/site";
import { tones, type OsApp } from "./apps";
import type { ClockReading } from "./clock";
import { LumiMark, Tile } from "./Icon";
import styles from "../os.module.css";

export type Rect = { x: number; y: number; w: number; h: number };

/* ---------------------------------------------------------------- Control centre */

type CcProps = {
  open: boolean;
  panelRef: RefObject<HTMLDivElement | null>;
  scrimRef: RefObject<HTMLDivElement | null>;
  clock: ClockReading | null;
  soundOn: boolean;
  theme: "dark" | "light";
  onSound: () => void;
  onTheme: () => void;
  onCopy: () => Promise<boolean>;
  onLock: () => void;
  onClose: () => void;
};

export function ControlCentre({
  open,
  panelRef,
  scrimRef,
  clock,
  soundOn,
  theme,
  onSound,
  onTheme,
  onCopy,
  onLock,
  onClose,
}: CcProps) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className={styles.cc} data-open={open} inert={!open}>
      <div ref={scrimRef} className={styles.ccScrim} onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className={styles.ccPanel} role="dialog" aria-label="Control centre">
        <div className={styles.ccHead}>
          <span className={styles.ccTitle}>Control centre</span>
          <span className={styles.ccDate}>{clock?.date ?? ""}</span>
        </div>
        <button type="button" className={styles.ccTile} aria-pressed={soundOn} onClick={onSound} data-cc-first>
          <span className={styles.ccGlyph} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
              {soundOn ? (
                <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              ) : (
                <path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              )}
            </svg>
          </span>
          <span>
            <span className={styles.ccName}>Sound</span>
            <span className={styles.ccState}>{soundOn ? "On" : "Off"}</span>
          </span>
        </button>
        <button type="button" className={styles.ccTile} aria-pressed={theme === "light"} onClick={onTheme}>
          <span className={styles.ccGlyph} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M12 5a7 7 0 0 1 0 14z" fill="currentColor" />
            </svg>
          </span>
          <span>
            <span className={styles.ccName}>Wallpaper</span>
            <span className={styles.ccState}>{theme === "light" ? "Light" : "Dark"}</span>
          </span>
        </button>
        <button
          type="button"
          className={`${styles.ccTile} ${styles.ccWide}`}
          onClick={async () => setCopied((await onCopy()) ? "copied" : "failed")}
        >
          <span className={styles.ccGlyph} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <rect x="3.5" y="6" width="17" height="12.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M5 8l7 5 7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <span className={styles.ccWideText}>
            <span className={styles.ccName}>{site.email}</span>
            <span className={styles.ccState}>
              {copied === "copied" ? "Copied to the clipboard" : copied === "failed" ? "Select the address to copy it" : "Copy email"}
            </span>
          </span>
        </button>
        <a className={styles.ccTile} href={site.links.github.href} target="_blank" rel="noopener noreferrer">
          <span className={styles.ccGlyph} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="7.5" cy="6" r="2" />
              <circle cx="7.5" cy="18" r="2" />
              <circle cx="16.5" cy="9" r="2" />
              <path d="M7.5 8v8M16.5 11c0 3.5-3 4-8.5 4.6" />
            </svg>
          </span>
          <span>
            <span className={styles.ccName}>GitHub</span>
            <span className={styles.ccState}>{site.links.github.handle}</span>
          </span>
        </a>
        <button type="button" className={styles.ccTile} onClick={onLock}>
          <span className={styles.ccGlyph} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="5" y="10.5" width="14" height="9.5" rx="3" />
              <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
            </svg>
          </span>
          <span>
            <span className={styles.ccName}>Lock</span>
            <span className={styles.ccState}>Back to the lock screen</span>
          </span>
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Quick actions */

type QuickItem =
  | { label: string; kind: "open" }
  | { label: string; kind: "copy" }
  | { label: string; kind: "link"; href: string; internal?: boolean };

function quickItems(app: OsApp): QuickItem[] {
  if (app.kind === "project" && app.project) {
    const p = app.project;
    const items: QuickItem[] = [
      { label: "Open", kind: "open" },
      { label: "View case study", kind: "link", href: `/work/${p.slug}`, internal: true },
    ];
    if (p.links.live) items.push({ label: "Open live site", kind: "link", href: p.links.live });
    if (p.links.repo) items.push({ label: "Source", kind: "link", href: p.links.repo });
    return items;
  }
  if (app.kind === "experience") {
    return [
      { label: "Open", kind: "open" },
      ...experience.links.map((l): QuickItem => ({ label: l.label, kind: "link", href: l.href })),
    ];
  }
  if (app.kind === "mail") {
    return [
      { label: "Write an email", kind: "open" },
      { label: "Copy address", kind: "copy" },
    ];
  }
  if (app.kind === "external") {
    return [{ label: `Open ${app.label}`, kind: "link", href: app.href }];
  }
  return [{ label: "Open", kind: "open" }];
}

type QuickProps = {
  app: OsApp;
  rect: Rect;
  screenW: number;
  screenH: number;
  onClose: () => void;
  onOpen: () => void;
  onCopy: () => Promise<boolean>;
};

export function QuickActions({ app, rect, screenW, screenH, onClose, onOpen, onCopy }: QuickProps) {
  const items = quickItems(app);
  const [copied, setCopied] = useState(false);
  const menuW = Math.min(220, screenW - 24);
  const menuH = items.length * 44 + 12;
  const below = rect.y + rect.h + 14 + menuH < screenH - 24;
  const left = Math.max(12, Math.min(screenW - menuW - 12, rect.x + rect.w / 2 - menuW / 2));
  const style = below
    ? { left, top: rect.y + rect.h + 14, width: menuW }
    : { left, bottom: screenH - rect.y + 14, width: menuW };

  return (
    <div className={styles.quick} role="dialog" aria-label={`${app.label}, quick actions`}>
      <div className={styles.quickScrim} onClick={onClose} aria-hidden="true" />
      <span className={styles.quickIcon} style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} aria-hidden="true">
        <Tile glyph={app.glyph} tone={app.tone} size="fill" />
      </span>
      <ul className={styles.quickMenu} style={style} data-below={below}>
        {items.map((it, i) => (
          <li key={it.label}>
            {it.kind === "link" ? (
              it.internal ? (
                <Link
                  className={styles.quickItem}
                  href={it.href}
                  ref={i === 0 ? (el: HTMLAnchorElement | null) => el?.focus({ preventScroll: true }) : undefined}
                >
                  {it.label}
                </Link>
              ) : (
                <a
                  className={styles.quickItem}
                  href={it.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  ref={i === 0 ? (el: HTMLAnchorElement | null) => el?.focus({ preventScroll: true }) : undefined}
                >
                  {it.label}
                  <span className={styles.quickHint}>New tab</span>
                </a>
              )
            ) : (
              <button
                type="button"
                className={styles.quickItem}
                ref={i === 0 ? (el: HTMLButtonElement | null) => el?.focus({ preventScroll: true }) : undefined}
                onClick={async () => {
                  if (it.kind === "open") onOpen();
                  else setCopied(await onCopy());
                }}
              >
                {it.kind === "copy" && copied ? "Copied" : it.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------------- Banner, boot, HUD */

export function Banner({ show, onEmail, onDismiss }: { show: boolean; onEmail: () => void; onDismiss: () => void }) {
  return (
    <div className={styles.banner} data-show={show} inert={!show} role="status">
      {show && (
        <>
          <Tile glyph="mail" tone={tones.tangerine} size="sm" />
          <div className={styles.bannerText}>
            <p className={styles.bannerApp}>LumiOS</p>
            <p className={styles.bannerMsg}>Emmanuel is open to full-stack and mobile roles.</p>
          </div>
          <button type="button" className={styles.bannerAction} onClick={onEmail}>
            Email
          </button>
          <button type="button" className={styles.bannerClose} onClick={onDismiss} aria-label="Dismiss">
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </>
      )}
    </div>
  );
}

export function Boot({ bootRef }: { bootRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={bootRef} className={styles.boot} data-layer="boot" aria-hidden="true">
      <div className={styles.bootInner}>
        <span data-boot-mark className={styles.bootMarkWrap}>
          <LumiMark gradientId="lumi-boot-ring" className={styles.bootMark} />
        </span>
        <span data-boot-word className={styles.bootWord}>
          LumiOS
        </span>
        <span className={styles.bootTrack}>
          <span data-boot-bar className={styles.bootBar} />
        </span>
      </div>
    </div>
  );
}

export function VolumeHud({ level }: { level: number | null }) {
  return (
    <div className={styles.hud} data-show={level !== null} aria-hidden="true">
      <span className={styles.hudFill} style={{ height: `${Math.round((level ?? 0) * 100)}%` }} />
    </div>
  );
}
