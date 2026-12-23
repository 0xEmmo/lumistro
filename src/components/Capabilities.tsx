"use client";

import { useState } from "react";
import { capabilities } from "@/content/site";
import styles from "./Capabilities.module.css";

export default function Capabilities() {
  const [active, setActive] = useState(0);
  const current = capabilities[active];

  return (
    <section id="capabilities" className={`band band-night ${styles.wrap}`}>
      <div className="shell">
        <header className={styles.head} data-reveal="pending">
          <p className="label">02 — Capabilities</p>
          <h2 className={`display ${styles.title}`}>What the hands can actually ship.</h2>
        </header>

        <div className={styles.layout}>
          <ol className={styles.list}>
            {capabilities.map((item, i) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={i === active ? styles.rowOn : styles.row}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={() => setActive(i)}
                >
                  <span>{item.id}</span>
                  <strong>{item.title}</strong>
                </button>
              </li>
            ))}
          </ol>

          <aside className={styles.card} aria-live="polite">
            <div className={styles.layer} />
            <div className={styles.layerTwo} />
            <div className={styles.cardBody}>
              <p className="label">{current.id}</p>
              <h3 className={`serif ${styles.cardTitle}`}>{current.title}</h3>
              <p>{current.detail}</p>
              <p className={styles.proof}>Seen in {current.proof}</p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
