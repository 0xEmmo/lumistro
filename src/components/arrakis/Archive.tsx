"use client";

import { useMemo, useState } from "react";
import { projects } from "@/content/projects";
import { archiveGroupBySlug, type ArchiveGroup } from "@/content/flagships";

const filters: { id: "all" | ArchiveGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "web", label: "Web Apps" },
  { id: "product", label: "Product & Brand" },
  { id: "experiments", label: "Experiments" },
];

export default function Archive() {
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");

  const rows = useMemo(() => {
    if (filter === "all") return projects;
    return projects.filter((project) => archiveGroupBySlug[project.slug] === filter);
  }, [filter]);

  return (
    <section id="archive" className="section" data-section="archive">
      <header className="section-head">
        <p className="section-kicker">Act III — Selected archive</p>
        <h2>Seventeen shipped builds.</h2>
      </header>

      <div className="filters" role="tablist" aria-label="Archive filters">
        {filters.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? "is-on" : ""}
            data-filter={item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <ol className="archive-list" data-archive-count={rows.length}>
        {rows.map((project) => {
          const href = project.links.live || project.links.repo || `/work/${project.slug}`;
          const external = Boolean(project.links.live || project.links.repo);
          return (
            <li key={project.slug} data-archive-row={project.slug}>
              <a
                className="archive-row"
                href={href}
                target={external ? "_blank" : undefined}
                rel={external ? "noreferrer" : undefined}
              >
                <span className="archive-index">{project.index}</span>
                <span className="archive-name">{project.name}</span>
                <span className="archive-cat">{project.category}</span>
                <span className="archive-year">{project.year}</span>
                <span className="archive-go">{project.links.live ? "Live ↗" : "Open →"}</span>
              </a>
              <a className="archive-case" href={`/work/${project.slug}`}>
                Case study
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
