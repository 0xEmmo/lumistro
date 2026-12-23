"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { directions } from "./directions";
import styles from "./switcher.module.css";

/** Floating control for moving between the four directions while reviewing them. */
export default function Switcher() {
  const pathname = usePathname();
  const [open, setOpen] = useState(true);
  if (pathname === "/variations") return null;
  const current = directions.findIndex((d) => pathname?.startsWith(`/variations/${d.slug}`));

  return (
    <nav className={styles.switcher} data-open={open} aria-label="Design directions">
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={open ? "Hide the direction switcher" : "Show the direction switcher"}
      >
        {current >= 0 ? current + 1 : "?"}/4
      </button>
      {open && (
        <>
          <ol className={styles.list}>
            {directions.map((d, i) => (
              <li key={d.slug}>
                <Link
                  href={`/variations/${d.slug}`}
                  className={styles.link}
                  aria-current={i === current ? "page" : undefined}
                >
                  <span className={styles.dot} style={{ background: d.swatch[1] }} aria-hidden="true" />
                  {d.name}
                </Link>
              </li>
            ))}
          </ol>
          <Link href="/variations" className={styles.all}>
            All four
          </Link>
        </>
      )}
    </nav>
  );
}
