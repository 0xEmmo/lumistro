"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { projects } from "@/content/projects";
import BoardSandbox from "./BoardSandbox";
import MarketSandbox from "./MarketSandbox";
import styles from "./Bench.module.css";

const BENCH = ["opinionmarket", "board", "lagos-live", "foodician", "third-mainland", "ajo"] as const;

export default function Bench() {
  const items = useMemo(() => BENCH.map((slug) => projects.find((project) => project.slug === slug)!).filter(Boolean), []);
  const [slug, setSlug] = useState<(typeof BENCH)[number]>("opinionmarket");
  const [view, setView] = useState<"hand" | "desk">("hand");
  const project = items.find((item) => item.slug === slug) ?? items[0];

  return (
    <section id="bench" className={`band band-paper ${styles.bench}`}>
      <div className={`shell ${styles.wrap}`}>
        <header className={styles.head} data-reveal="pending">
          <p className="label">01 — The bench</p>
          <h2 className={`display ${styles.title}`}>Operate the work, don’t just look at it.</h2>
          <p className={styles.lede}>
            Switch a build onto the instrument. OpinionMarket opens a Market Floor ticket. Board talks to the live Lagos route finder. The rest sit in the same hand-or-desk frame.
          </p>
        </header>

        <div className={styles.stage}>
          <div className={styles.rail} role="tablist" aria-label="Bench projects">
            {items.map((item) => (
              <button
                key={item.slug}
                type="button"
                role="tab"
                aria-selected={item.slug === slug}
                className={item.slug === slug ? styles.railOn : styles.railBtn}
                onClick={() => setSlug(item.slug as (typeof BENCH)[number])}
              >
                <span>{item.index}</span>
                {item.name}
              </button>
            ))}
          </div>

          <div className={styles.instrumentCol}>
            <div className={styles.viewToggle} role="group" aria-label="Instrument view">
              <button type="button" className={view === "hand" ? styles.viewOn : styles.viewBtn} onClick={() => setView("hand")}>
                Hand
              </button>
              <button type="button" className={view === "desk" ? styles.viewOn : styles.viewBtn} onClick={() => setView("desk")}>
                Desk
              </button>
            </div>

            <div className={view === "hand" ? styles.hand : styles.desk}>
              <div className={styles.bezel}>
                <div className={styles.status}>
                  <span />
                  Lumistro instrument
                  <span />
                </div>
                <div className={styles.screen}>
                  {project.slug === "opinionmarket" && <MarketSandbox />}
                  {project.slug === "board" && <BoardSandbox />}
                  {project.slug !== "opinionmarket" && project.slug !== "board" && (
                    <div className={styles.preview}>
                      {project.image ? (
                        <Image
                          src={project.image.src}
                          alt={project.image.alt}
                          width={project.image.width}
                          height={project.image.height}
                          sizes={view === "hand" ? "320px" : "720px"}
                        />
                      ) : (
                        <div className={styles.previewFallback}>
                          <p className="label">{project.category}</p>
                          <h3 className="serif">{project.name}</h3>
                          <p>{project.tagline}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <aside className={styles.specs}>
            <p className="label">{project.category}</p>
            <h3 className={`serif ${styles.specName}`}>{project.name}</h3>
            <p className={styles.specTag}>{project.tagline}</p>
            <ul className={styles.stack}>
              {project.stack.slice(0, 6).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <div className={styles.specLinks}>
              <Link href={`/work/${project.slug}`}>Case study</Link>
              {project.links.live && (
                <a href={project.links.live} target="_blank" rel="noreferrer">
                  Live site
                </a>
              )}
              {project.links.prototype && (
                <a href={project.links.prototype} target="_blank" rel="noreferrer">
                  Prototype
                </a>
              )}
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
