"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./keys.module.css";

export type Command = {
  id: string;
  group: "Go to" | "Actions" | "Projects";
  label: string;
  hint?: string;
  keywords?: string;
} & ({ kind: "action"; run: () => void } | { kind: "link"; href: string; external?: boolean });

type Props = {
  open: boolean;
  onClose: () => void;
  commands: Command[];
  /** Mirrors palette typing onto the keyboard model. */
  onType?: (data: string | null, inputType: string) => void;
};

const GROUPS: Command["group"][] = ["Go to", "Actions", "Projects"];

function rank(commands: Command[], q: string) {
  const query = q.trim().toLowerCase();
  if (!query) return commands;
  const tokens = query.split(/\s+/);
  return commands
    .map((c) => {
      const label = c.label.toLowerCase();
      const hay = `${label} ${c.group.toLowerCase()} ${c.keywords?.toLowerCase() ?? ""}`;
      if (!tokens.every((t) => hay.includes(t))) return null;
      const score = (label.startsWith(tokens[0]) ? 4 : 0) + (label.includes(tokens[0]) ? 2 : 0);
      return { c, score };
    })
    .filter((x): x is { c: Command; score: number } => !!x)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.c);
}

/** ⌘K command palette: every section, action, link and project, reachable from the keyboard. */
export default function Palette({ open, onClose, commands, onType }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const uid = useId();

  const results = useMemo(() => {
    const ranked = rank(commands, q);
    // Keep groups together when browsing; trust the ranking when searching.
    return q.trim() ? ranked : GROUPS.flatMap((g) => ranked.filter((c) => c.group === g));
  }, [commands, q]);
  const current = Math.min(active, Math.max(0, results.length - 1));
  const headers = useMemo(
    () => results.map((c, i) => (!q.trim() && (i === 0 || results[i - 1].group !== c.group) ? c.group : null)),
    [results, q],
  );

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      const r = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(r);
    }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const close = () => {
    setQ("");
    setActive(0);
    onClose();
  };

  const activate = (index: number) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    el?.click();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % Math.max(1, results.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + results.length) % Math.max(1, results.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results.length) activate(current);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.palette}
      aria-label="Command palette"
      data-palette
      onClose={close}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
    >
      <div className={styles.paletteInner}>
        <div className={styles.paletteField}>
          <svg viewBox="0 0 20 20" aria-hidden="true" className={styles.paletteIcon}>
            <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="m13 13 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            className={styles.paletteInput}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
              const ne = e.nativeEvent as InputEvent;
              onType?.(ne.data ?? null, ne.inputType ?? "");
            }}
            onKeyDown={onKeyDown}
            placeholder="Search sections, projects and links…"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-activedescendant={results.length ? `${uid}-opt-${current}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className={styles.paletteEsc}>esc</kbd>
        </div>
        <ul ref={listRef} id={`${uid}-list`} role="listbox" className={styles.paletteList} aria-label="Commands">
          {results.length === 0 && (
            <li className={styles.paletteEmpty} role="presentation">
              Nothing matches “{q}”. Try a project name, “email” or “GitHub”.
            </li>
          )}
          {results.map((c, i) => {
            const header = headers[i];
            const common = {
              id: `${uid}-opt-${i}`,
              role: "option" as const,
              "aria-selected": i === current,
              "data-index": i,
              className: styles.paletteItem,
              onMouseMove: () => i !== current && setActive(i),
              tabIndex: -1,
            };
            const body = (
              <>
                <span className={styles.paletteLabel}>{c.label}</span>
                {c.hint && <span className={styles.paletteHint}>{c.hint}</span>}
              </>
            );
            return (
              <li key={c.id} role="presentation">
                {header && (
                  <span className={styles.paletteGroup} aria-hidden="true">
                    {header}
                  </span>
                )}
                {c.kind === "action" ? (
                  <button
                    type="button"
                    {...common}
                    onClick={() => {
                      c.run();
                      close();
                    }}
                  >
                    {body}
                  </button>
                ) : c.external ? (
                  <a {...common} href={c.href} target="_blank" rel="noopener noreferrer" onClick={close}>
                    {body}
                  </a>
                ) : (
                  <Link {...common} href={c.href} onClick={close}>
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        <p className={styles.paletteFoot} aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>enter</kbd> to open
          </span>
        </p>
      </div>
    </dialog>
  );
}
