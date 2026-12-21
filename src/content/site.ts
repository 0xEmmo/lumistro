import { projects } from "./projects";

export const site = {
  name: "Emmanuel Balogun",
  role: "Full-Stack & Mobile Developer",
  location: "Lagos, Nigeria",
  timezone: "Africa/Lagos",
  email: "lumistrodev@gmail.com",
  url: "https://lumistro.vercel.app",
  revision: "2026.12",
  availability: "Open to full-stack & mobile roles",
  openTo: ["Full-time", "Contract", "Freelance"],
  links: { github: "https://github.com/0xEmmo", x: "https://x.com/lumistro", linkedin: "https://www.linkedin.com/in/emmanuel-balogun-a40844440", instagram: "https://www.instagram.com/lumistro_/" },
} as const;

export const statement = {
  headline: "I build the whole thing, and then keep it running.",
  lede: "I'm a full-stack and mobile developer in Lagos. At OpinionMarket I build the website, the API and the iOS and Android app for a live prediction market. On my own I ship web products with React, Next.js and TypeScript, and the systems behind them: Node and Express APIs, Supabase and Postgres, payments and webhooks.",
};

export const figures = [
  { value: String(projects.length), unit: "projects", label: "Events, food, commerce, fintech, transit, accessibility, AI and automation" },
  { value: String(projects.filter((p) => p.links.live).length), unit: "live", label: "Public deployments you can open right now" },
  { value: "3", unit: "platforms", label: "Web, iOS and Android, shipped in production at OpinionMarket" },
];

export const principles = [
  { id: "P-01", rule: "Make the first screen useful.", note: "A visitor should understand what a product is, who it is for and what to do next without waiting for a long animation or a second round trip." },
  { id: "P-02", rule: "Design for the device people actually have.", note: "Responsive is not a smaller desktop. I start with the phone, the network and the context a person is in when they need the product." },
  { id: "P-03", rule: "One source of truth beats three clever copies.", note: "Shared rules, typed data and reusable components keep interfaces consistent and make changes safer as a project grows." },
  { id: "P-04", rule: "A failure should tell someone what to do next.", note: "Empty states, errors and loading states are product surfaces. They should explain the situation instead of leaving the user staring at a broken screen." },
  { id: "P-05", rule: "Ship the interface the value needs.", note: "Sometimes that means a polished React product; sometimes it means a focused landing page or a fast tool. The right build is the one that helps the user sooner." },
  { id: "P-06", rule: "Keep the visual system intentional.", note: "Tokens, type, spacing and roles make a product feel like one product instead of a collection of screens assembled at different times." },
];

export const stack = [
  { group: "Languages", items: [{ name: "TypeScript", note: "Typed code across the interface, the API and the database layer" }, { name: "JavaScript", note: "Interactive web products, APIs and browser experiences" }, { name: "SQL", note: "Postgres and MySQL schemas, migrations and row-level security policies" }, { name: "HTML / CSS", note: "Semantic structure, responsive layouts and custom visual systems" }] },
  { group: "Frontend", items: [{ name: "React", note: "Product interfaces, dashboards and reusable component systems" }, { name: "Next.js (App Router)", note: "Server and client components, API routes, middleware and SEO metadata" }, { name: "Tailwind CSS / shadcn/ui", note: "Consistent responsive foundations with room for a specific visual voice" }, { name: "Zustand / TanStack Query", note: "Client state for carts and sessions; cached, typed server data" }, { name: "Vite / CSS Modules", note: "Fast builds and hand-written styles when a design needs its own vocabulary" }] },
  { group: "Mobile", items: [{ name: "React Native / Expo", note: "One TypeScript codebase for the OpinionMarket iOS and Android app, with Expo Router" }, { name: "EAS Build & Updates", note: "Store builds, App Store and Google Play submission, and over-the-air fixes on release channels" }, { name: "Native features", note: "Apple sign-in, secure storage, camera and document upload, in-app payment pages and share cards" }] },
  { group: "Backend & data", items: [{ name: "Node.js / Express", note: "API servers, Next.js route handlers and scheduled jobs" }, { name: "tRPC", note: "End-to-end typed APIs from the database to React hooks" }, { name: "Supabase / Postgres", note: "Auth, row-level security, realtime subscriptions and storage" }, { name: "MySQL / Drizzle ORM", note: "Typed schemas and checked-in migrations" }, { name: "Payments & webhooks", note: "Paystack, Flutterwave and OPay, verified on the server and reconciled from webhooks" }, { name: "Redis", note: "Caching and shared state behind a live trading API" }] },
  { group: "Delivery & AI", items: [{ name: "Git / GitHub", note: "Versioned work, collaboration and a readable project history" }, { name: "Vercel", note: "Preview-first deployment and a short path from build to live URL" }, { name: "Testing", note: "Vitest and Node test suites for business logic and access rules" }, { name: "AI integrations", note: "LLM features with guardrails placed inside real product workflows" }] },
];

export const profile = {
  paragraphs: [
    "I'm a full-stack and mobile developer based in Lagos. I work on the part of a product people see, like the screen, the flow and the brand, and on the systems underneath that keep it working.",
    "Since November 2026 I've been a developer at OpinionMarket, a Nigerian prediction market. I built its iOS and Android app on my own, and I'm the top contributor to its website and API. Before that, and alongside it, I've built products for events, restaurants, Lagos transport, commerce and AI tools. I like work with real users and real constraints.",
    "On the web I build with React, Next.js, TypeScript and Tailwind CSS. On mobile I use React Native and Expo. On the backend I work with Node and Express, Postgres with Drizzle or Supabase, Redis, tRPC, and payment providers and their webhooks.",
  ],
  seeking: "I'm open to full-stack, frontend or mobile roles, remote or in Lagos, on a team that treats careful design and solid engineering as equally important.",
};

export type Experience = {
  company: string;
  org?: string;
  url?: string;
  role: string;
  period: string;
  location: string;
  summary: string;
  figures: { value: string; label: string }[];
  highlights: { area: string; body: string }[];
  stack: string[];
};

export const experience: Experience[] = [
  {
    company: "OpinionMarket",
    org: "DPAY Nigeria",
    url: "https://opinionmarket.ng",
    role: "Full-Stack & Mobile Developer",
    period: "Nov 2026 — Present",
    location: "Lagos",
    summary: "OpinionMarket is a Nigerian prediction market where people trade on the outcomes of real events in sports, politics and entertainment. I work on the whole product: the website, the admin panel, the Node API, and the iOS and Android app, which I built on my own.",
    figures: [
      { value: "580+", label: "commits across web, mobile and API repositories" },
      { value: "Solo", label: "author of the iOS and Android app" },
      { value: "#1", label: "contributor to the website and the API" },
    ],
    highlights: [
      { area: "Mobile app", body: "Built the iOS and Android app alone in React Native and Expo. It has sign-in through Privy and Apple, deposits that return you to the app, account deletion with a 30-day grace period, and the comment reporting and blocking the app stores require. Fixes ship over the air through Expo Updates, on separate production and preview channels." },
      { area: "Challenge", body: "Designed and built Challenge, the head-to-head feature, across web, mobile and server. Players challenge a friend on any market, take open challenges, join group pools that split the pot, ask for rematches and share result cards. Free credit has checks that stop the same phone, device, bank account or ID from claiming it twice." },
      { area: "API", body: "Top contributor to the Express, Postgres and Drizzle API. I added OPay deposits next to Flutterwave, idempotency keys, per-user rate limits, a checker that clears stuck deposits, unit tests for the pricing engine, and the security fixes made before launch." },
      { area: "Admin & operations", body: "Built the admin tools the team runs the business on: KYC review with report counts, staff roles for markets, customer care and finance, referral tracking, featured-market pinning, and a finance and growth report that compares each period with the one before." },
      { area: "Website", body: "Shipped the Next.js website's market feed with closing-soon filters, a sports board with team logos, referral and identity-verification screens, light mode, and a fix for a featured slideshow that made iPhone Safari run out of memory." },
      { area: "OpinionMarket World", body: "Building the international version on my own. Players anywhere take 1v1 challenges on crypto prices and sports, and winnings settle in USDT." },
    ],
    stack: ["React Native", "Expo", "Next.js", "TypeScript", "Node.js", "Express", "PostgreSQL", "Drizzle ORM", "Redis", "Privy", "TanStack Query", "Flutterwave", "OPay"],
  },
];
