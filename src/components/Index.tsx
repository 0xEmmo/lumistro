"use client";

import { addTransitionType, startTransition, useEffect, useRef, useState, ViewTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { projects, kindLabels, otherRepos, type Kind } from "@/content/projects";
import styles from "./Index.module.css";

const kinds = Object.keys(kindLabels) as Kind[];
const counts = Object.fromEntries(kinds.map((k) => [k, projects.filter((p) => p.kind === k).length])) as Record<Kind, number>;

export default function Index() {
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [hover, setHover] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const shown = filter === "all" ? projects : projects.filter((p) => p.kind === filter);
  const hovered = projects.find((p) => p.slug === hover);

  // The preview trails the pointer, tilting with its speed.
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const el = previewRef.current;
    const list = listRef.current;
    if (!el || !list) return;
    let x = 0, y = 0, cx = 0, cy = 0, raf = 0, seen = false;
    const onMove = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!seen) {
        cx = x;
        cy = y;
        seen = true;
        el.dataset.ready = "";
      }
    };
    const loop = () => {
      const dx = x - cx;
      cx += dx * 0.14;
      cy += (y - cy) * 0.14;
      const tilt = Math.max(-10, Math.min(10, dx * 0.06));
      el.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -50%) rotate(${tilt}deg)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    list.addEventListener("pointermove", onMove);
    const onLeave = () => {
      seen = false;
      delete el.dataset.ready;
    };
    list.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      list.removeEventListener("pointerleave", onLeave);
      list.removeEventListener("pointermove", onMove);
    };
  }, []);

  const choose = (next: Kind | "all") =>
    startTransition(() => {
      addTransitionType("filter");
      setFilter(next);
    });

  return (
    <section id="index" className={styles.index} aria-labelledby="index-title">
      <div className={styles.stripes} aria-hidden="true" />
      <div className={styles.head}>
        <h2 id="index-title" className={`display ${styles.title}`} data-stretch="">
          Every build
        </h2>
        <p className={styles.intro}>
          All {projects.length} projects, from full platforms with payments and offline check-in to small tools I built
          for myself. Each one has a write-up.
        </p>
      </div>

      <div className={styles.filters} role="group" aria-label="Filter projects">
        <button type="button" aria-pressed={filter === "all"} onClick={() => choose("all")}>
          Everything <span>{projects.length}</span>
        </button>
        {kinds.map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => choose(k)}>
            {kindLabels[k]} <span>{counts[k]}</span>
          </button>
        ))}
      </div>

      <ol ref={listRef} className={styles.list} onPointerLeave={() => setHover(null)}>
        {shown.map((p) => (
          <ViewTransition
            key={p.slug}
            name={`row-${p.slug}`}
            enter={{ filter: "row-in", default: "none" }}
            exit={{ filter: "row-out", default: "none" }}
            update={{ filter: "row-move", default: "none" }}
            default="none"
          >
            <li className={styles.item}>
              <Link
                href={`/work/${p.slug}`}
                transitionTypes={["nav-forward"]}
                className={styles.row}
                data-cursor="Read"
                onPointerEnter={(e) => {
                  if (e.pointerType !== "mouse") return;
                  setArmed(true);
                  setHover(p.slug);
                }}
              >
                <span className={`display ${styles.name}`}>{p.name}</span>
                <span className={styles.tagline}>{p.tagline}</span>
                <span className={styles.meta}>
                  <span className={styles.stack}>{p.stack.slice(0, 3).join(", ")}</span>
                  <span className={styles.flags}>
                    {p.links.live && <span className={styles.flag}>Live</span>}
                    {p.links.repo && <span className={styles.flag}>Code</span>}
                    <span>{p.year}</span>
                  </span>
                </span>
              </Link>
            </li>
          </ViewTransition>
        ))}
      </ol>

      <div className={styles.more}>
        <p>Also on GitHub:</p>
        <ul>
          {otherRepos.map((r) => (
            <li key={r.name}>
              <a href={r.href} target="_blank" rel="noreferrer" className="ink-link">
                {r.name}
              </a>{" "}
              <span>{r.note}</span>
            </li>
          ))}
        </ul>
      </div>

      <div ref={previewRef} className={styles.preview} data-on={hovered ? "" : undefined} aria-hidden="true">
        {armed && projects.map((p) => (
          <div key={p.slug} className={styles.previewCard} data-active={p.slug === hover || undefined}>
            {p.image ? (
              <Image src={p.image.src} alt="" width={p.image.width} height={p.image.height} sizes="380px" />
            ) : (
              <span className={styles.previewType}>
                <span className="display">{p.name}</span>
                <span>{p.stack.slice(0, 2).join(" and ")}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <div className={styles.stripes} aria-hidden="true" />
    </section>
  );
}
