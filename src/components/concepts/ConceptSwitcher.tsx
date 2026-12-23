"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CONCEPTS } from "@/content/concepts";
import styles from "./ConceptSwitcher.module.css";

export default function ConceptSwitcher() {
  const pathname = usePathname();

  return (
    <nav className={styles.pill} aria-label="Concept switcher">
      {CONCEPTS.map((concept) => {
        const active = pathname === concept.href;
        return (
          <Link
            key={concept.id}
            href={concept.href}
            className={active ? `${styles.item} ${styles.active}` : styles.item}
            aria-current={active ? "page" : undefined}
          >
            {concept.label}
          </Link>
        );
      })}
    </nav>
  );
}
