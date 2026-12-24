"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { SandHeadingFx } from "./sandHeadingFx";
import styles from "../../sandtype.module.css";

type Props = { id: string; className?: string; children: ReactNode };

/**
 * A section heading blasted out of sand (#16): it forms from grains blown in from upwind as it scrolls into view and
 * blows away downwind once scrolled past. The heading text itself is the accessible truth; the effect only masks it
 * while grains stand in for it. Reduced motion keeps plain text; the low tier gets a light dissolve.
 */
export default function SandHeading({ id, className, children }: Props) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fx = new SandHeadingFx(el);
    return () => fx.dispose();
  }, []);

  return (
    <h2 ref={ref} id={id} className={`${styles.heading} ${className ?? ""}`} data-sand-heading>
      {children}
    </h2>
  );
}
