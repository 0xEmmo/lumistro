/** Attribute the page puts the stack on (JSON array of strings), so the scene never imports a content module. */
export const SPICE_WORDS_ATTR = "data-spice-words";

const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+orm$/, "")
    .replace(/[^a-z0-9]+/g, "");

/** The tech stack for the spice vision layer: the current job's stack first, then every capability tool, deduplicated. */
export function stackWords(primary: readonly string[], groups: readonly { tools: readonly string[] }[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of [...primary, ...groups.flatMap((g) => g.tools)]) {
    const k = key(w);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

/** Read the words the page published on `[data-spice-words]`. */
export function readStackWords(root: ParentNode | null): string[] {
  const el = (root ?? document).querySelector<HTMLElement>(`[${SPICE_WORDS_ATTR}]`);
  const raw = el?.getAttribute(SPICE_WORDS_ATTR);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((w): w is string => typeof w === "string" && w.trim().length > 0) : [];
  } catch {
    return [];
  }
}
