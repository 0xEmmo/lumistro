import { projects, type Project } from "@/content/projects";
import type { ProjectInfo, SceneData } from "./_scene/core/types";

/** What the server page hands to the scene and the work zone: featured projects first, in page order, then the rest. */
export function buildSceneData(): SceneData {
  const info = (p: Project): ProjectInfo => ({
    slug: p.slug,
    name: p.name,
    tagline: p.tagline,
    summary: p.summary,
    year: p.year,
    kind: p.kind,
    category: p.category,
    featured: p.featured,
    stack: p.stack,
    outcomes: p.outcomes,
    image: p.image ? { src: p.image.src, width: p.image.width, height: p.image.height, alt: p.image.alt } : null,
    href: `/work/${p.slug}`,
    live: p.links.live ?? null,
    repo: p.links.repo ?? null,
  });
  return { projects: [...projects.filter((p) => p.featured), ...projects.filter((p) => !p.featured)].map(info) };
}
