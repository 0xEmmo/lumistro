import type { Project } from "./projects";

export type Flagship = Project & {
  prototype?: string;
  workplace?: string;
};

export const flagships: Flagship[] = [
  {
    slug: "opinion-market",
    index: "F1",
    name: "OpinionMarket",
    tagline: "A real-time prediction and opinion market across web and mobile",
    summary:
      "Full-stack and mobile work at dPay.ng on OpinionMarket: live markets, outcome pricing, and a product surface that has to stay coherent on the web and in the mobile app.",
    year: "2026",
    role: "Full-Stack & Mobile App Developer · dPay.ng",
    category: "Markets · Web & mobile",
    featured: true,
    stack: ["React", "Next.js", "TypeScript", "React Native", "Node.js", "Real-time data"],
    links: { live: "https://www.opinionmarket.ng" },
    prototype: "https://opinionmarket-landing.vercel.app",
    workplace: "dPay.ng",
    problem:
      "A prediction market is only useful if the question, the price, and the action stay readable while the numbers move. OpinionMarket has to carry that across a public web product and a mobile app without splitting into two different products.",
    brief: [
      "Present live markets with clear outcomes, implied chance, and a path into a position.",
      "Keep the web and mobile surfaces aligned so a market reads the same wherever someone opens it.",
      "Ship production interface and application work as Full-Stack Developer at dPay.ng.",
    ],
    decisions: [
      {
        title: "One product language across web and mobile",
        body: "Market titles, outcome rows, and chance figures follow the same hierarchy on both surfaces, so a returning user does not have to relearn the floor.",
        tradeoff: "Shared structure constrains layout experiments, but it keeps the product recognisable.",
      },
      {
        title: "Live figures stay labelled as live",
        body: "Prices and countdowns are treated as moving data, not static marketing numbers. The interface has to remain legible while those values update.",
        tradeoff: "More state to manage than a brochure site, which is the point of the product.",
      },
    ],
    outcomes: [
      { value: "Live", label: "public market at opinionmarket.ng" },
      { value: "Web + mobile", label: "one product across both surfaces" },
    ],
    limits: [
      "Market coverage and settlement rules belong to the product, not this portfolio write-up.",
    ],
  },
  {
    slug: "board",
    index: "F2",
    name: "Board",
    tagline: "A public transit guide for Lagos commuters",
    summary:
      "A Next.js web app that helps someone mark where they are standing and where they are going, then walks them to the shelter, jetty, or station and tells them what to shout.",
    year: "2026",
    role: "Full-stack developer",
    category: "Transit · Web app",
    featured: true,
    stack: ["Next.js", "TypeScript", "Neon Postgres", "Crowdsourced routes"],
    links: { live: "https://board-lagos.vercel.app" },
    problem:
      "Lagos transit knowledge lives in people's heads: which danfo to board, where to stand, what to shout. A useful guide has to turn that into a route a stranger can follow.",
    brief: [
      "Let a commuter mark an origin and a destination.",
      "Return a practical path: walk, board, and the call to make at the stop.",
      "Collect route contributions so the map can grow beyond a single author's knowledge.",
    ],
    decisions: [
      {
        title: "Directions a person can act on",
        body: "The product answers with the shelter, jetty, or station and the shout, not a generic pin on a map.",
        tradeoff: "Copy has to stay specific to each corridor, which is slower than a one-size itinerary.",
      },
      {
        title: "Routes as contributed data",
        body: "Crowdsourced route contributions sit in Neon Postgres so the guide is not frozen at launch.",
        tradeoff: "Contributed data needs review; an unreviewed route is worse than a missing one.",
      },
    ],
    outcomes: [
      { value: "Live", label: "public deployment at board-lagos.vercel.app" },
      { value: "Transit", label: "origin-to-destination guidance for Lagos commuters" },
    ],
    limits: [
      "Coverage depends on the routes that have been recorded and checked.",
    ],
  },
];

export type ArchiveGroup = "web" | "product" | "experiments";

export const archiveGroupBySlug: Record<string, ArchiveGroup> = {
  "lagos-live": "web",
  foodician: "web",
  "third-mainland": "experiments",
  ajo: "web",
  "focus-lens": "experiments",
  ewa: "product",
  koko: "web",
  haze: "product",
  "ai-news-surface": "web",
  "biras-place": "product",
  retrospacer: "product",
  "deans-cup": "web",
  "lumistro-pitch": "product",
  "lumistro-relay": "experiments",
  "signal-monitor": "experiments",
  offcut: "experiments",
  insatiable: "product",
};
