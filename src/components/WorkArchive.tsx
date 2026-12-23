"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { otherRepos, projects, workFilters } from "@/content/projects";
import { site } from "@/content/site";
import styles from "./WorkArchive.module.css";

export default function WorkArchive() {
  const [filter, setFilter] = useState<(typeof workFilters)[number]["id"]>("all");

  const visible = useMemo(
    () => (filter === "all" ? projects : projects.filter((project) => project.track === filter)),
    [filter],
  );

  return (
    <section id="work" className={`band band-paper ${styles.wrap}`}>
      <div className="shell">
        <header className={styles.head} data-reveal="pending">
          <p className="label">03 — Work archive</p>
          <h2 className={`display ${styles.title}`}>{projects.length} builds, written up properly.</h2>
          <p className={styles.lede}>
            OpinionMarket and Board sit at the top. Every case study keeps the problem, the decisions and the trade-offs.
          </p>
        </header>

        <div className={styles.filters} role="tablist" aria-label="Filter work">
          {workFilters.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={filter === item.id ? styles.filterOn : styles.filter}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <ol className={styles.list}>
          {visible.map((project) => (
            <li key={project.slug} className={styles.item}>
              <Link href={`/work/${project.slug}`} className={styles.row}>
                <span className={styles.index}>{project.index}</span>
                <div>
                  <div className={styles.titleRow}>
                    <h3 className={`serif ${styles.name}`}>{project.name}</h3>
                    <span className={styles.category}>{project.category}</span>
                  </div>
                  <p className={styles.tagline}>{project.tagline}</p>
                </div>
                <span className={styles.cta}>Case study</span>
              </Link>
            </li>
          ))}
        </ol>

        <div className={styles.appendix}>
          <p className="label">Further repositories</p>
          <ul>
            {otherRepos.map((repo) => (
              <li key={repo.name}>
                <a href={repo.href} target="_blank" rel="noreferrer">
                  <strong>{repo.name}</strong>
                  <span>{repo.note}</span>
                </a>
              </li>
            ))}
          </ul>
          <a href={site.links.github} target="_blank" rel="noreferrer" className={styles.github}>
            All repositories on GitHub
          </a>
        </div>
      </div>
    </section>
  );
}
