"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import Image from "next/image";
import { site, experience } from "@/content/site";
import { projects } from "@/content/projects";
import { allApps, dockApps, homePages, type OsApp, type WideId, type WidgetId } from "./apps";
import type { ClockReading } from "./clock";
import { Tile } from "./Icon";
import styles from "../os.module.css";

type Props = {
  homeRef: RefObject<HTMLDivElement | null>;
  inert: boolean;
  clock: ClockReading | null;
  onOpen: (id: string, el: HTMLElement | null) => void;
  onQuick: (id: string, el: HTMLElement) => void;
  onPress: () => void;
  onCopyEmail: () => Promise<boolean>;
};

const STACK_TOP = ["React Native", "Expo", "Next.js", "TypeScript", "Node.js", "PostgreSQL"].filter((t) =>
  experience.stack.includes(t),
);

/** Three projects whose screenshots read well at thumbnail size. */
const WORK_PICKS = ["lagos-live", "board", "third-mainland"]
  .map((id) => allApps[id])
  .filter((a): a is OsApp => !!a?.project?.image);

/** Moves focus to the nearest item in the arrow's direction, across both home pages and the dock. */
function spatialNext(current: HTMLElement, items: HTMLElement[], key: string) {
  const c = current.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const dx = r.left + r.width / 2 - cx;
    const dy = r.top + r.height / 2 - cy;
    let primary: number;
    let cross: number;
    if (key === "ArrowRight") {
      if (dx <= 4) continue;
      primary = dx;
      cross = Math.abs(dy);
    } else if (key === "ArrowLeft") {
      if (dx >= -4) continue;
      primary = -dx;
      cross = Math.abs(dy);
    } else if (key === "ArrowDown") {
      if (dy <= 4) continue;
      primary = dy;
      cross = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primary = -dy;
      cross = Math.abs(dx);
    }
    const score = primary + cross * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export default function Home({ homeRef, inert, clock, onOpen, onQuick, onPress, onCopyEmail }: Props) {
  const pagesRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const drag = useRef<{ id: number; x0: number; s0: number; active: boolean } | null>(null);

  const goTo = (i: number) => {
    const el = pagesRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
  };

  const onScroll = () => {
    const el = pagesRef.current;
    if (!el || !el.clientWidth) return;
    const p = Math.round(el.scrollLeft / el.clientWidth);
    if (p !== page) setPage(p);
  };

  // Mouse users can drag between pages; touch and trackpads scroll natively.
  const onPagesDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = pagesRef.current;
    if (!el) return;
    drag.current = { id: e.pointerId, x0: e.clientX, s0: el.scrollLeft, active: false };
  };
  const onPagesMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = pagesRef.current;
    if (!d || !el || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    if (!d.active) {
      if (Math.abs(dx) < 7) return;
      d.active = true;
      el.dataset.dragging = "true";
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer may already be gone */
      }
    }
    el.scrollLeft = d.s0 - dx;
  };
  const onPagesUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    const el = pagesRef.current;
    if (!d || !el || !d.active) return;
    delete el.dataset.dragging;
    const dx = e.clientX - d.x0;
    const w = el.clientWidth || 1;
    const fling = Math.abs(dx) > w * 0.18 ? -Math.sign(dx) : 0;
    const base = Math.round(d.s0 / w);
    const target = Math.max(0, Math.min(homePages.length - 1, base + fling));
    goTo(target);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const current = (e.target as HTMLElement).closest<HTMLElement>("[data-nav]");
    const root = homeRef.current;
    if (!current || !root) return;
    const next = spatialNext(current, Array.from(root.querySelectorAll<HTMLElement>("[data-nav]")), e.key);
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={homeRef} className={styles.home} data-layer="home" inert={inert} onKeyDown={onKeyDown}>
      <div
        ref={pagesRef}
        className={styles.pages}
        onScroll={onScroll}
        onPointerDown={onPagesDown}
        onPointerMove={onPagesMove}
        onPointerUp={onPagesUp}
        onPointerCancel={onPagesUp}
      >
        {homePages.map((pg, i) => (
          <section key={i} className={styles.page} aria-label={`Home screen, page ${i + 1} of ${homePages.length}`}>
            {pg.widgets.map((w) => (
              <Widget key={w} id={w} clock={clock} onOpen={onOpen} />
            ))}
            {pg.apps.map((app) => (
              <AppIcon key={app.id} app={app} onOpen={onOpen} onQuick={onQuick} onPress={onPress} />
            ))}
            <WideWidget id={pg.wide} onOpen={onOpen} onCopyEmail={onCopyEmail} />
          </section>
        ))}
      </div>

      <div className={styles.dots}>
        {homePages.map((_, i) => (
          <button
            key={i}
            type="button"
            className={styles.dotBtn}
            aria-label={`Show page ${i + 1}`}
            aria-current={page === i ? "true" : undefined}
            onClick={() => goTo(i)}
          >
            <span />
          </button>
        ))}
      </div>

      <nav className={styles.dock} aria-label="Dock">
        {dockApps.map((app) => (
          <AppIcon key={app.id} app={app} onOpen={onOpen} onQuick={onQuick} onPress={onPress} inDock />
        ))}
      </nav>
    </div>
  );
}

function AppIcon({
  app,
  onOpen,
  onQuick,
  onPress,
  inDock = false,
}: {
  app: OsApp;
  onOpen: (id: string, el: HTMLElement | null) => void;
  onQuick: (id: string, el: HTMLElement) => void;
  onPress: () => void;
  inDock?: boolean;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const longFired = useRef(false);

  useEffect(() => {
    const t = timer;
    return () => {
      if (t.current) clearTimeout(t.current);
    };
  }, []);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    if (e.button !== 0) return;
    longFired.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    const el = e.currentTarget;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      start.current = null;
      longFired.current = true;
      onQuick(app.id, el);
    }, 480);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    const s = start.current;
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) clear();
  };

  const onClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (longFired.current) {
      e.preventDefault();
      longFired.current = false;
      return;
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (app.external) {
      onPress();
      return;
    }
    e.preventDefault();
    onOpen(app.id, e.currentTarget);
  };

  const onContextMenu = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    clear();
    longFired.current = false;
    onQuick(app.id, e.currentTarget);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLAnchorElement>) => {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      onQuick(app.id, e.currentTarget);
    }
  };

  return (
    <a
      href={app.href}
      className={styles.app}
      data-app-id={app.id}
      data-nav
      data-arrive
      data-dock={inDock || undefined}
      target={app.external ? "_blank" : undefined}
      rel={app.external ? "noopener noreferrer" : undefined}
      draggable={false}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={clear}
      onPointerCancel={clear}
      onPointerLeave={clear}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      <span className={styles.tileSlot} data-tile>
        <Tile glyph={app.glyph} tone={app.tone} />
      </span>
      <span className={inDock ? styles.srOnly : styles.label}>
        {app.label}
        {app.external && <span className={styles.srOnly}> (opens in a new tab)</span>}
      </span>
    </a>
  );
}

function Widget({
  id,
  clock,
  onOpen,
}: {
  id: WidgetId;
  clock: ClockReading | null;
  onOpen: (id: string, el: HTMLElement | null) => void;
}) {
  if (id === "now") {
    return (
      <button
        type="button"
        className={styles.widget}
        data-widget="now"
        data-nav
        data-arrive
        onClick={(e) => onOpen("opinionmarket", e.currentTarget)}
      >
        <span className={styles.wHead}>
          <span className={styles.liveDot} aria-hidden="true" />
          Now
        </span>
        <span className={styles.wTitle}>{experience.role}</span>
        <span className={styles.wSub}>
          {experience.company}, {experience.employer}
        </span>
      </button>
    );
  }

  if (id === "availability") {
    return (
      <button
        type="button"
        className={styles.widget}
        data-widget="availability"
        data-nav
        data-arrive
        onClick={(e) => onOpen("mail", e.currentTarget)}
      >
        <span className={styles.wBig}>Open</span>
        <span className={styles.wText}>{site.availability.replace(/^Open\s+/i, "")}</span>
        <span className={styles.wChip}>Email me</span>
      </button>
    );
  }

  if (id === "clock") {
    return (
      <div className={styles.widget} data-widget="clock" data-arrive>
        <span className={styles.wHead}>Local time</span>
        <span className={styles.wBig} data-pending={clock ? undefined : true}>
          {clock?.time ?? "00:00"}
        </span>
        <span className={styles.wSub}>
          {site.location}
          <br />
          West Africa Time, UTC+1
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={styles.widget}
      data-widget="stack"
      data-nav
      data-arrive
      onClick={(e) => onOpen("about", e.currentTarget)}
    >
      <span className={styles.wHead}>Stack</span>
      <span className={styles.wList}>
        {STACK_TOP.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </span>
    </button>
  );
}

function WideWidget({
  id,
  onOpen,
  onCopyEmail,
}: {
  id: WideId;
  onOpen: (id: string, el: HTMLElement | null) => void;
  onCopyEmail: () => Promise<boolean>;
}) {
  if (id === "work") {
    return (
      <div className={`${styles.widget} ${styles.wide}`} data-widget="work" data-arrive>
        <button type="button" className={styles.workAll} data-nav onClick={(e) => onOpen("work", e.currentTarget)}>
          <span className={styles.wHead}>Work</span>
          <span className={styles.workCount}>{projects.length}</span>
          <span className={styles.workUnit}>projects</span>
        </button>
        <div className={styles.workThumbs}>
          {WORK_PICKS.map((app) => (
            <button
              key={app.id}
              type="button"
              className={styles.workThumb}
              data-nav
              onClick={(e) => onOpen(app.id, e.currentTarget)}
            >
              <Image
                src={app.project!.image!.src}
                width={app.project!.image!.width}
                height={app.project!.image!.height}
                sizes="(max-width: 600px) 30vw, 120px"
                alt=""
                draggable={false}
              />
              <span className={styles.workThumbLabel}>{app.label}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.widget} ${styles.wide}`} data-widget="contact" data-arrive>
      <span className={styles.wHead}>Write to me</span>
      <a className={styles.contactMail} href={`mailto:${site.email}`} data-nav>
        {site.email}
      </a>
      <CopyChip onCopyEmail={onCopyEmail} />
    </div>
  );
}

function CopyChip({ onCopyEmail }: { onCopyEmail: () => Promise<boolean> }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <button
      type="button"
      className={styles.contactCopy}
      data-nav
      data-state={state}
      onClick={async () => {
        const ok = await onCopyEmail();
        setState(ok ? "copied" : "failed");
      }}
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Select it to copy" : "Copy"}
    </button>
  );
}
