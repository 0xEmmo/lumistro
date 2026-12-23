"use client";

import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { site } from "@/content/site";
import { allApps, lockNotes } from "./apps";
import type { ClockReading } from "./clock";
import { Tile } from "./Icon";
import styles from "../os.module.css";

type DragHandlers = {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
};

type Props = {
  lockRef: RefObject<HTMLDivElement | null>;
  inert: boolean;
  clock: ClockReading | null;
  onUnlock: () => void;
  onNote: (appId: string) => void;
  drag: DragHandlers;
};

export default function Lock({ lockRef, inert, clock, onUnlock, onNote, drag }: Props) {
  return (
    <div
      ref={lockRef}
      className={styles.lock}
      data-layer="lock"
      inert={inert}
      role="region"
      aria-label="Lock screen"
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerUp}
    >
      <div className={styles.lockOwner} data-lock-in>
        <p className={styles.ownerName}>{site.name}</p>
        <p className={styles.ownerRole}>{site.role}</p>
        <a className={styles.ownerMail} href={`mailto:${site.email}`}>
          {site.email}
        </a>
      </div>

      <div className={styles.lockClock} data-lock-in>
        <p className={styles.lockDate} data-pending={clock ? undefined : true}>
          {clock?.date ?? "Monday 1 January"}
        </p>
        <p className={styles.lockTime} data-pending={clock ? undefined : true}>
          {clock?.time ?? "00:00"}
        </p>
      </div>

      <ul className={styles.notes} aria-label="Notifications">
        {lockNotes.map((n) => {
          const app = allApps[n.app];
          if (!app) return null;
          const inner = (
            <>
              <Tile glyph={app.glyph} tone={app.tone} size="xs" />
              <span className={styles.noteText}>
                <span className={styles.noteApp}>{app.label}</span>
                <span className={styles.noteTitle}>{n.title}</span>
                <span className={styles.noteBody}>{n.body}</span>
              </span>
            </>
          );
          return (
            <li key={n.id} data-lock-in>
              {app.external ? (
                <a className={styles.note} href={app.href} target="_blank" rel="noopener noreferrer">
                  {inner}
                  <span className={styles.srOnly}> (opens in a new tab)</span>
                </a>
              ) : (
                <button type="button" className={styles.note} onClick={() => onNote(app.id)}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <button type="button" className={styles.unlock} onClick={onUnlock} data-unlock data-lock-in>
        <svg className={styles.unlockArrow} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 12.5l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>Swipe up to unlock</span>
        <span className={styles.unlockBar} aria-hidden="true" />
      </button>
    </div>
  );
}
