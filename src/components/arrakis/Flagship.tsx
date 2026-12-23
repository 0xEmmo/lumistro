"use client";

import { useState } from "react";
import { flagships, type Flagship } from "@/content/flagships";

function Panel({ item, onOpen }: { item: Flagship; onOpen: () => void }) {
  return (
    <article
      className="flag-panel"
      data-flagship={item.slug}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * 100;
        const y = ((event.clientY - rect.top) / rect.height) * 100;
        event.currentTarget.style.setProperty("--mx", `${x}%`);
        event.currentTarget.style.setProperty("--my", `${y}%`);
      }}
    >
      <p className="flag-index">{item.index}</p>
      <h3 className="flag-name">{item.name}</h3>
      <p className="flag-tag">{item.tagline}</p>
      <p className="flag-role">{item.role}</p>
      <ul className="flag-stack">
        {item.stack.map((tech) => (
          <li key={tech}>{tech}</li>
        ))}
      </ul>
      <div className="flag-actions">
        {item.links.live && (
          <a href={item.links.live} target="_blank" rel="noreferrer">
            Open live ↗
          </a>
        )}
        {item.prototype && (
          <a href={item.prototype} target="_blank" rel="noreferrer">
            Prototype ↗
          </a>
        )}
        <button type="button" onClick={onOpen}>
          Case notes
        </button>
      </div>
    </article>
  );
}

export default function FlagshipWork() {
  const [open, setOpen] = useState<Flagship | null>(null);

  return (
    <section id="work" className="section" data-section="work">
      <header className="section-head">
        <p className="section-kicker">Act II — Flagship work</p>
        <h2>Two products in production.</h2>
      </header>
      <div className="flag-grid">
        {flagships.map((item) => (
          <Panel key={item.slug} item={item} onOpen={() => setOpen(item)} />
        ))}
      </div>

      {open && (
        <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
          <button type="button" className="drawer-backdrop" aria-label="Close" onClick={() => setOpen(null)} />
          <div className="drawer-panel">
            <p className="section-kicker">{open.category}</p>
            <h3 id="drawer-title">{open.name}</h3>
            <p>{open.summary}</p>
            <p className="drawer-problem">{open.problem}</p>
            <ul>
              {open.brief.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="flag-actions">
              {open.links.live && (
                <a href={open.links.live} target="_blank" rel="noreferrer">
                  Open live ↗
                </a>
              )}
              {open.prototype && (
                <a href={open.prototype} target="_blank" rel="noreferrer">
                  Prototype ↗
                </a>
              )}
              <a href={`/work/${open.slug}`}>Full case study</a>
              <button type="button" onClick={() => setOpen(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
