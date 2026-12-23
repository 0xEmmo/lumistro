"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { projects } from "@/content/projects";
import { site } from "@/content/site";
import styles from "./CommandPalette.module.css";

type Item = { id: string; label: string; hint: string; run: () => void };

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("lumistro:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("lumistro:palette", onOpen);
    };
  }, []);

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => {
      setOpen(false);
      router.push(href);
    };
    return [
      { id: "bench", label: "Open the bench", hint: "Home", run: go("/#bench") },
      { id: "work", label: "Work archive", hint: "Home", run: go("/#work") },
      { id: "contact", label: "Contact", hint: "Home", run: go("/#contact") },
      {
        id: "email",
        label: copied ? "Email copied" : "Copy email",
        hint: site.email,
        run: async () => {
          try {
            await navigator.clipboard.writeText(site.email);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        },
      },
      { id: "github", label: "GitHub", hint: "@0xEmmo", run: () => window.open(site.links.github, "_blank") },
      { id: "linkedin", label: "LinkedIn", hint: "Emmanuel Balogun", run: () => window.open(site.links.linkedin, "_blank") },
      { id: "instagram", label: "Instagram", hint: "@lumistro_", run: () => window.open(site.links.instagram, "_blank") },
      ...projects.map((project) => ({
        id: project.slug,
        label: project.name,
        hint: project.category,
        run: go(`/work/${project.slug}`),
      })),
    ];
  }, [copied, router]);

  const visible = items.filter((item) => `${item.label} ${item.hint}`.toLowerCase().includes(query.toLowerCase()));

  if (!open) return null;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Command palette">
      <div className={styles.panel}>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Jump to a project, copy email, open a profile"
        />
        <ul>
          {visible.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={item.run}>
                <span>{item.label}</span>
                <em>{item.hint}</em>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.close} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </div>
  );
}
