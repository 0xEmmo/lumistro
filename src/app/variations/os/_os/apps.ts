import { projects, featuredProjects, type Project } from "@/content/projects";
import { site, experience } from "@/content/site";

export type Glyph =
  | "ticket"
  | "route"
  | "bowl"
  | "bridge"
  | "coins"
  | "drop"
  | "calendar"
  | "mist"
  | "tab"
  | "bubble"
  | "news"
  | "glass"
  | "star"
  | "cup"
  | "flag"
  | "wave"
  | "clip"
  | "signal"
  | "grid"
  | "monogram"
  | "market"
  | "mail"
  | "branch"
  | "in"
  | "camera";

/** An icon's colour: gradient stops and the glyph colour on top of them. */
export type Tone = { from: string; to: string; ink: string };

export type AppKind = "project" | "experience" | "about" | "work" | "mail" | "external";

export type OsApp = {
  id: string;
  label: string;
  kind: AppKind;
  glyph: Glyph;
  tone: Tone;
  /** Where the icon links when it is not opened inside LumiOS: no JavaScript, or a modifier-click. */
  href: string;
  external?: boolean;
  project?: Project;
};

export const tones = {
  coral: { from: "#ff8a7a", to: "#e0335c", ink: "#ffffff" },
  tangerine: { from: "#ffb867", to: "#ff6a1f", ink: "#ffffff" },
  sun: { from: "#ffe28f", to: "#f4a51f", ink: "#3a1d00" },
  lime: { from: "#dcf78a", to: "#7fc23a", ink: "#1b3200" },
  green: { from: "#7debb0", to: "#16975a", ink: "#ffffff" },
  teal: { from: "#6be6d3", to: "#0f9884", ink: "#ffffff" },
  sky: { from: "#94d6ff", to: "#2a7ff2", ink: "#ffffff" },
  cobalt: { from: "#97a3ff", to: "#3640d4", ink: "#ffffff" },
  violet: { from: "#cdaaff", to: "#7444ee", ink: "#ffffff" },
  magenta: { from: "#ff92cb", to: "#e2367a", ink: "#ffffff" },
  plum: { from: "#74428f", to: "#2a0f3d", ink: "#ffb27a" },
  paper: { from: "#ffffff", to: "#e9e1f0", ink: "#2a0f3d" },
  graphite: { from: "#4d4756", to: "#1d1a22", ink: "#ffffff" },
  insta: { from: "#ffa24d", to: "#e2367a", ink: "#ffffff" },
  market: { from: "#6aaeff", to: "#1356d2", ink: "#ffffff" },
} satisfies Record<string, Tone>;

const projectLook: Record<string, { glyph: Glyph; tone: Tone; label?: string }> = {
  "lagos-live": { glyph: "ticket", tone: tones.coral },
  board: { glyph: "route", tone: tones.green },
  foodician: { glyph: "bowl", tone: tones.tangerine },
  "third-mainland": { glyph: "bridge", tone: tones.cobalt },
  ajo: { glyph: "coins", tone: tones.sun },
  ewa: { glyph: "drop", tone: tones.magenta },
  koko: { glyph: "calendar", tone: tones.violet },
  haze: { glyph: "mist", tone: tones.teal },
  "focus-lens": { glyph: "tab", tone: tones.lime },
  "lumistro-relay": { glyph: "bubble", tone: tones.plum, label: "Relay" },
  "ai-news-surface": { glyph: "news", tone: tones.graphite, label: "AI News" },
  "biras-place": { glyph: "glass", tone: tones.coral },
  retrospacer: { glyph: "star", tone: tones.violet, label: "Retrospacer" },
  "deans-cup": { glyph: "cup", tone: tones.lime, label: "Dean’s Cup" },
  "lumistro-pitch": { glyph: "flag", tone: tones.paper, label: "Pitch" },
  insatiable: { glyph: "wave", tone: tones.magenta },
  offcut: { glyph: "clip", tone: tones.tangerine },
  "signal-monitor": { glyph: "signal", tone: tones.sky, label: "Signal" },
};

function projectApp(p: Project): OsApp {
  const look = projectLook[p.slug] ?? { glyph: "grid" as Glyph, tone: tones.graphite };
  return {
    id: p.slug,
    label: look.label ?? p.name,
    kind: "project",
    glyph: look.glyph,
    tone: look.tone,
    href: `/work/${p.slug}`,
    project: p,
  };
}

const opinionmarket: OsApp = {
  id: "opinionmarket",
  label: experience.company,
  kind: "experience",
  glyph: "market",
  tone: tones.market,
  href: experience.links[0].href,
};

const about: OsApp = { id: "about", label: "About", kind: "about", glyph: "monogram", tone: tones.plum, href: "/#about" };
const work: OsApp = { id: "work", label: "Work", kind: "work", glyph: "grid", tone: tones.paper, href: "/#index" };
const mail: OsApp = { id: "mail", label: "Mail", kind: "mail", glyph: "mail", tone: tones.tangerine, href: `mailto:${site.email}` };

const github: OsApp = {
  id: "github",
  label: site.links.github.label,
  kind: "external",
  glyph: "branch",
  tone: tones.graphite,
  href: site.links.github.href,
  external: true,
};
const linkedin: OsApp = {
  id: "linkedin",
  label: site.links.linkedin.label,
  kind: "external",
  glyph: "in",
  tone: tones.cobalt,
  href: site.links.linkedin.href,
  external: true,
};
const instagram: OsApp = {
  id: "instagram",
  label: site.links.instagram.label,
  kind: "external",
  glyph: "camera",
  tone: tones.insta,
  href: site.links.instagram.href,
  external: true,
};

const featured = featuredProjects.map(projectApp);
const others = projects.filter((p) => !p.featured).map(projectApp);

export type WidgetId = "now" | "availability" | "clock" | "stack";
/** Full-width widgets that close each page. */
export type WideId = "work" | "contact";

export type HomePage = { widgets: [WidgetId, WidgetId]; apps: OsApp[]; wide: WideId };

export const homePages: HomePage[] = [
  { widgets: ["now", "availability"], apps: [work, about, ...featured, instagram], wide: "work" },
  { widgets: ["clock", "stack"], apps: others, wide: "contact" },
];

export const dockApps: OsApp[] = [mail, github, linkedin, opinionmarket];

export const allApps: Record<string, OsApp> = Object.fromEntries(
  [...featured, ...others, opinionmarket, about, work, mail, github, linkedin, instagram].map((a) => [a.id, a]),
);

export const projectApps: OsApp[] = [...featured, ...others];

/** Lock-screen notifications. Every line is taken from the content files. */
export type Note = { id: string; app: string; title: string; body: string };

const challenge = experience.work.find((w) => w.title === "Challenge");
const commits = experience.figures[0];

export const lockNotes: Note[] = [
  {
    id: "note-challenge",
    app: "opinionmarket",
    title: challenge ? `${challenge.title} is live` : experience.company,
    body: "The head-to-head mode I designed and built across web, iOS, Android and the server.",
  },
  {
    id: "note-lagos-live",
    app: "lagos-live",
    title: "Offline check-in at the door",
    body: "Door staff keep scanning QR tickets when the venue’s network drops, and scans sync when it returns.",
  },
  {
    id: "note-board",
    app: "board",
    title: "Fastest, cheapest or different",
    body: "Routes across danfo, BRT, keke, rail and ferry, each with a fare range in naira.",
  },
  {
    id: "note-commits",
    app: "github",
    title: `${commits.value} commits`,
    body: `Across ${experience.company}’s web, mobile and API code.`,
  },
];

/** "Events · Ticketing platform" becomes "Ticketing platform". */
export function categoryType(p: Project) {
  const parts = p.category.split("·").map((s) => s.trim());
  return parts[parts.length - 1] ?? p.category;
}

export function hostOf(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
