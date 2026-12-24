"use client";

import { bus, useChannel } from "../../_scene/bus";
import type { ProjectInfo } from "../../_scene/core/types";
import styles from "../../desert.module.css";
import s from "../../ride.module.css";

/*
 * The panel beside the ride: the project whose stone is being passed (bus.rideIndex, written by the scene), then
 * "More work" at the ring of stones. Real text and links throughout; prev/next jump along the ride. On small screens
 * it docks to the bottom as a compact bar with a Map button.
 */

type Props = {
  featured: ProjectInfo[];
  rest: ProjectInfo[];
  lede: string;
  /** Number of ride stops: one per featured project, then the ring. */
  stops: number;
  onGo: (stop: number) => void;
  mapOpen: boolean;
  onMap: (open: boolean) => void;
};

const firstSentence = (t: string) => t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t;
const shortStack = (stack: string[]) =>
  stack
    .slice(0, 4)
    .map((x) => x.replace(/\s*\(.*?\)/g, ""))
    .join(" · ");
const pad = (n: number) => String(n).padStart(2, "0");

export default function RidePanel({ featured, rest, lede, stops, onGo, mapOpen, onMap }: Props) {
  const index = useChannel(bus.rideIndex, -1);
  const trance = useChannel(bus.trance, 0);
  const n = featured.length;
  const ring = index >= n;
  const p = index >= 0 && index < n ? featured[index] : null;
  const stop = index < 0 ? -1 : Math.min(index, n);
  const vision = trance > 0.05;
  const status = p ? `Project ${index + 1} of ${n}: ${p.name}` : ring ? "More work" : "";

  return (
    <div className={s.panelWrap}>
      <article className={s.panel} data-vision={vision || undefined} data-kind={p ? "project" : ring ? "ring" : "intro"} data-scene-avoid>
        <div key={index} className={s.panelBody}>
          {p ? (
            <>
              <p className={s.eyebrow}>
                <span className={s.num}>{pad(index + 1)}</span>
                <span>{p.category}</span>
              </p>
              <h3 className={s.name}>{p.name}</h3>
              <p className={s.tagline}>{p.tagline}</p>
              <p className={s.summary}>{firstSentence(p.summary)}</p>
              {vision && p.outcomes.length > 0 && (
                <dl className={s.outcomes}>
                  {p.outcomes.slice(0, 3).map((o) => (
                    <div key={o.label}>
                      <dt>{o.value}</dt>
                      <dd>{o.label}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className={s.stack}>{shortStack(p.stack)}</p>
              <p className={s.links}>
                <a className={s.primary} href={p.href}>
                  Case study<span className={styles.srOnly}>: {p.name}</span>
                </a>
                {p.live && (
                  <a className={styles.textLink} href={p.live} target="_blank" rel="noopener noreferrer">
                    Live site<span className={styles.srOnly}>: {p.name}</span>
                  </a>
                )}
                {p.repo && (
                  <a className={styles.textLink} href={p.repo} target="_blank" rel="noopener noreferrer">
                    Source<span className={styles.srOnly}>: {p.name}</span>
                  </a>
                )}
              </p>
            </>
          ) : ring ? (
            <>
              <p className={s.eyebrow}>
                <span>{rest.length} more projects</span>
              </p>
              <h3 className={s.name}>More work</h3>
              <ul className={s.ringList}>
                {rest.map((r) => (
                  <li key={r.slug}>
                    <a href={r.href}>
                      <span className={s.ringName}>{r.name}</span>
                      <span className={s.ringTag}>{r.category}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className={s.introLede}>{lede}</p>
              <p className={s.hint}>Keep scrolling to pass each one. Select a stone to open its case study, or use the map to jump ahead.</p>
            </>
          )}
        </div>
        <nav className={s.step} aria-label="Projects on the ride">
          <button type="button" className={s.stepBtn} onClick={() => onGo(Math.max(stop - 1, 0))} disabled={stop <= 0}>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M10 3 5 8l5 5" />
            </svg>
            <span className={styles.srOnly}>Previous project</span>
          </button>
          <span className={s.stepCount} aria-hidden="true">
            {p ? `${pad(index + 1)} / ${pad(n)}` : ring ? "More work" : `${pad(n)} projects`}
          </span>
          <button type="button" className={s.stepBtn} onClick={() => onGo(Math.min(stop + 1, stops - 1))} disabled={stop >= stops - 1}>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="m6 3 5 5-5 5" />
            </svg>
            <span className={styles.srOnly}>Next project</span>
          </button>
          <button type="button" className={s.mapBtn} aria-expanded={mapOpen} onClick={() => onMap(!mapOpen)}>
            Map
          </button>
        </nav>
      </article>
      <p className={styles.srOnly} aria-live="polite">
        {status}
      </p>
    </div>
  );
}
