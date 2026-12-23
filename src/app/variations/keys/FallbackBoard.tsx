"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { boardKeys, charToCode, codeToIds } from "./_scene/layout";
import styles from "./keys.module.css";

export type BoardHandle = {
  keyDown: (code: string) => boolean;
  keyUp: (code: string) => void;
  tap: (code: string, hold?: number, volume?: number) => void;
  typeText: (text: string) => void;
  releaseAll: () => void;
};

/**
 * The keyboard drawn in CSS, for browsers without WebGL. It mirrors typing the same way
 * the 3D model does, so the page keeps its idea even when the model cannot render.
 */
export default function FallbackBoard({ ref }: { ref?: Ref<BoardHandle> }) {
  const [held, setHeld] = useState<Record<string, number>>({});
  const timers = useRef<Set<number>>(new Set());

  useEffect(() => {
    const set = timers.current;
    return () => {
      set.forEach((t) => clearTimeout(t));
      set.clear();
    };
  }, []);

  useImperativeHandle(ref, () => {
    const change = (code: string, delta: number) => {
      const ids = codeToIds.get(code);
      if (!ids) return false;
      setHeld((h) => {
        const next = { ...h };
        for (const id of ids) next[id] = Math.max(0, (next[id] ?? 0) + delta);
        return next;
      });
      return true;
    };
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        timers.current.delete(t);
        fn();
      }, ms);
      timers.current.add(t);
    };
    return {
      keyDown: (code) => change(code, 1),
      keyUp: (code) => {
        change(code, -1);
      },
      tap: (code, hold = 0.08) => {
        if (change(code, 1)) later(() => change(code, -1), hold * 1000);
      },
      typeText: (text) => {
        text
          .slice(0, 24)
          .split("")
          .forEach((ch, i) => {
            const hit = charToCode(ch);
            if (!hit) return;
            later(() => {
              change(hit.code, 1);
              later(() => change(hit.code, -1), 70);
            }, i * 85);
          });
      },
      releaseAll: () => setHeld({}),
    };
  }, []);

  return (
    <div className={styles.fallback} aria-hidden="true">
      {boardKeys.map((k) => (
        <span
          key={k.id}
          className={styles.fbKey}
          data-kind={k.kind}
          data-down={(held[k.id] ?? 0) > 0}
          style={{ gridColumn: `${k.x * 4 + 1} / span ${k.w * 4}`, gridRow: k.row + 1 }}
        >
          <span className={styles.fbLegend}>{k.legend === "none" ? "" : k.label}</span>
        </span>
      ))}
    </div>
  );
}
