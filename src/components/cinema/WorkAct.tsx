"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { featuredSlugs, featuredWork, type FeaturedProject } from "@/content/featured";
import { projects } from "@/content/projects";
import styles from "./cinema.module.css";

function TiltCard({ project }: { project: FeaturedProject }) {
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const shot = view === "mobile" && project.mobile ? project.mobile : project.desktop;

  return (
    <article
      className={styles.card}
      onPointerMove={(event) => {
        const card = event.currentTarget;
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        const rx = (0.5 - y) * 8;
        const ry = (x - 0.5) * 10;
        card.style.transform = `perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg)`;
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.transform = "perspective(1200px) rotateX(0deg) rotateY(0deg)";
      }}
    >
      <div className={styles.cardMeta}>
        <p className={styles.cardIndex}>
          {project.index} · {project.name}
        </p>
        <h3 className={styles.cardName}>{project.name}</h3>
        <p className={styles.cardKicker}>{project.kicker}</p>
        <p className={styles.cardSummary}>{project.summary}</p>
        <p className={styles.stack}>{project.stack.join("  ·  ")}</p>
        <div className={styles.cardActions}>
          <a className={styles.liveLink} href={project.live} target="_blank" rel="noreferrer">
            Open live
          </a>
          {project.prototype && (
            <a className={styles.ghostLink} href={project.prototype} target="_blank" rel="noreferrer">
              Prototype
            </a>
          )}
          <Link className={styles.ghostLink} href={`/work/${project.slug}`}>
            Case study
          </Link>
          {project.mobile && (
            <div className={styles.viewToggle} role="group" aria-label={`${project.name} view`}>
              <button
                type="button"
                className={view === "desktop" ? styles.active : undefined}
                onClick={() => setView("desktop")}
              >
                Desktop
              </button>
              <button
                type="button"
                className={view === "mobile" ? styles.active : undefined}
                onClick={() => setView("mobile")}
              >
                Mobile
              </button>
            </div>
          )}
        </div>
      </div>
      <div className={`${styles.preview} ${view === "mobile" ? styles.previewMobile : ""}`}>
        <Image
          src={shot.src}
          width={shot.width}
          height={shot.height}
          alt={shot.alt}
          sizes={view === "mobile" ? "280px" : "(min-width: 860px) 560px, 100vw"}
        />
      </div>
    </article>
  );
}

export default function WorkAct() {
  const [open, setOpen] = useState(false);
  const archive = useMemo(
    () => projects.filter((project) => !featuredSlugs.has(project.slug)),
    [],
  );

  return (
    <section className={styles.work} id="work" aria-label="Selected work">
      <div className={styles.workHead} data-reveal="pending">
        <p className={styles.actLabel}>Act III — Selected work</p>
        <h2 className={styles.workTitle}>Four monoliths.</h2>
        <p className={styles.workLead}>
          Live products with a public URL. Open the build, switch desktop and mobile, or read the
          case study.
        </p>
      </div>

      <div className={styles.monoliths}>
        {featuredWork.map((project) => (
          <TiltCard key={project.slug} project={project} />
        ))}
      </div>

      <div className={styles.archive}>
        <button
          type="button"
          className={styles.archiveToggle}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span>Selected archive index</span>
          <span>{open ? "Close" : `${archive.length} more`}</span>
        </button>
        {open && (
          <ul className={styles.archiveList}>
            {archive.map((project) => (
              <li key={project.slug}>
                <Link href={`/work/${project.slug}`}>
                  <span className={styles.archiveIndex}>{project.index}</span>
                  <span>
                    <span className={styles.archiveName}>{project.name}</span>
                    <span className={styles.archiveCat}>{project.category}</span>
                  </span>
                  <span className={styles.archiveYear}>{project.year}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
