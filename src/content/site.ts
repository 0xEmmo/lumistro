import { projects } from "./projects";

export const site = {
  name: "Emmanuel Balogun",
  studio: "Lumistro",
  role: "Full-Stack & Mobile App Developer",
  location: "Lagos, Nigeria",
  timezone: "Africa/Lagos",
  email: "lumistrodev@gmail.com",
  url: "https://lumistro.vercel.app",
  revision: "2026.12",
  availability: "Open to full-time, contract, and freelance work",
  openTo: ["Full-time", "Contract", "Freelance"],
  workMode: "Remote or Lagos",
  links: {
    github: "https://github.com/0xEmmo",
    linkedin: "https://www.linkedin.com/in/emmanuel-balogun-a40844440",
    instagram: "https://www.instagram.com/lumistro_/",
  },
} as const;

export const statement = {
  headline: "I build the product people hold, and the system that keeps it honest.",
  lede: "I'm a full-stack and mobile app developer in Lagos. I design and ship web and mobile experiences in React, Next.js and TypeScript, then build the APIs, databases, payments and operational tools underneath them.",
};

export const figures = [
  {
    value: String(projects.length),
    unit: "projects",
    label: "Prediction markets, Lagos transit, events, food, commerce, maps, accessibility, AI and automation",
  },
  {
    value: String(projects.filter((p) => p.links.live).length),
    unit: "live",
    label: "Public deployments you can open right now",
  },
  { value: "3+", unit: "years", label: "Full-stack engineering across web and mobile products" },
];

export const principles = [
  {
    id: "P-01",
    rule: "Make the first screen useful.",
    note: "A visitor should understand what a product is, who it is for and what to do next without waiting for a long animation or a second round trip.",
  },
  {
    id: "P-02",
    rule: "Design for the device people actually have.",
    note: "Responsive is not a smaller desktop. I start with the phone, the network and the context a person is in when they need the product.",
  },
  {
    id: "P-03",
    rule: "One source of truth beats three clever copies.",
    note: "Shared rules, typed data and reusable components keep interfaces consistent and make changes safer as a project grows.",
  },
  {
    id: "P-04",
    rule: "A failure should tell someone what to do next.",
    note: "Empty states, errors and loading states are product surfaces. They should explain the situation instead of leaving the user staring at a broken screen.",
  },
  {
    id: "P-05",
    rule: "Ship the interface the value needs.",
    note: "Sometimes that means a polished React product; sometimes it means a focused landing page or a fast tool. The right build is the one that helps the user sooner.",
  },
  {
    id: "P-06",
    rule: "Keep the visual system intentional.",
    note: "Tokens, type, spacing and roles make a product feel like one product instead of a collection of screens assembled at different times.",
  },
];

export const stack = [
  {
    group: "Languages",
    items: [
      { name: "TypeScript", note: "Typed code across the interface, the API and the database layer" },
      { name: "JavaScript", note: "Interactive web products, APIs and browser experiences" },
      { name: "SQL", note: "Postgres and MySQL schemas, migrations and row-level security policies" },
      { name: "HTML / CSS", note: "Semantic structure, responsive layouts and custom visual systems" },
    ],
  },
  {
    group: "Frontend & mobile",
    items: [
      { name: "React", note: "Product interfaces, dashboards and reusable component systems" },
      { name: "Next.js (App Router)", note: "Server and client components, API routes, middleware and SEO metadata" },
      { name: "Mobile-first UI", note: "Thumb-reach layouts, bottom navigation, installable web apps and phone-native flows" },
      { name: "Tailwind CSS / shadcn/ui", note: "Consistent responsive foundations with room for a specific visual voice" },
      { name: "Zustand / TanStack Query", note: "Client state for carts and sessions; cached, typed server data" },
    ],
  },
  {
    group: "Backend & data",
    items: [
      { name: "Node.js / Express", note: "API servers, Next.js route handlers and scheduled jobs" },
      { name: "tRPC", note: "End-to-end typed APIs from the database to React hooks" },
      { name: "Supabase / Postgres / Neon", note: "Auth, row-level security, realtime subscriptions, storage and hosted Postgres" },
      { name: "MySQL / Drizzle ORM", note: "Typed schemas and checked-in migrations" },
      { name: "Payments & webhooks", note: "Paystack and Flutterwave checkout, server-side verification and webhook reconciliation" },
    ],
  },
  {
    group: "Delivery & AI",
    items: [
      { name: "Git / GitHub", note: "Versioned work, collaboration and a readable project history" },
      { name: "Vercel", note: "Preview-first deployment and a short path from build to live URL" },
      { name: "Testing", note: "Vitest and Node test suites for business logic and access rules" },
      { name: "AI integrations", note: "LLM features with guardrails placed inside real product workflows" },
    ],
  },
];

export const capabilities = [
  {
    id: "01",
    title: "FULL-STACK WEB",
    detail: "Next.js App Router products with typed data, server routes and interfaces that stay coherent from the first screen to the admin desk.",
    proof: "Lagos Live, Foodician, Ẹwà",
  },
  {
    id: "02",
    title: "MOBILE APPS",
    detail: "Phone-first product work: bottom navigation, thumb-reach tickets, GPS and map pins, offline check-in, and flows that still work on a crowded Lagos network.",
    proof: "OpinionMarket, Board, Lagos Live",
  },
  {
    id: "03",
    title: "INTERACTIVE UI & MOTION",
    detail: "Interfaces you can operate, not just look at — route sheets, market tickets, GPU maps, scent wheels and motion that respects reduced-motion settings.",
    proof: "Board, Third Mainland, Haze",
  },
  {
    id: "04",
    title: "BACKEND & DATA",
    detail: "Postgres, Neon, Supabase, tRPC and Express. Access rules, realtime screens, migrations and a single source of truth for the product.",
    proof: "Lagos Live, Lumistro Relay, Board",
  },
  {
    id: "05",
    title: "PAYMENTS & APIs",
    detail: "Paystack and Flutterwave checkout with server-side verification, webhook reconciliation, refunds and payouts recorded before the provider is trusted.",
    proof: "Lagos Live, Foodician",
  },
  {
    id: "06",
    title: "AI & AUTOMATION",
    detail: "Model features that stay inside a product workflow: approved facts, rules that run before the model, and tools that draft instead of sending.",
    proof: "Lumistro Relay, AI News Surface, OffCut",
  },
] as const;

export const experience = [
  {
    org: "dPay.ng",
    role: "Full-Stack Developer (OpinionMarket)",
    period: "2026 — Present",
    note: "Full-stack and mobile app engineering on OpinionMarket, the prediction market platform for trading on real-world events. The work started with an interactive Market Floor frontend prototype built for the assessment, then continued as full-time product engineering on the live web and mobile app experience.",
  },
  {
    org: "Independent / Lumistro",
    role: "Full-Stack & Mobile App Developer",
    period: "3+ years",
    note: "Web and mobile products for events, restaurants, commerce, transit, savings circles, accessibility and AI tools — designed, built and shipped end to end.",
  },
] as const;

export const education = {
  school: "University of Lagos",
  credential: "B.A. Philosophy",
} as const;

export const profile = {
  paragraphs: [
    "I'm a full-stack and mobile app developer based in Lagos. I work across the visible part of a product — the page, the flow, the phone in someone's hand — and the practical part underneath it that makes the experience hold together.",
    "At dPay.ng I work full-time on OpinionMarket, after building an interactive Market Floor prototype for the assessment. Alongside that I ship products of my own: Board, a free Lagos public transport guide, and a set of full-stack builds covering ticketing, restaurants, commerce, maps and AI tools.",
    "On the frontend I build with React, Next.js, TypeScript and Tailwind CSS. On the backend I work with Node and Express, tRPC, Supabase, Neon and Postgres, MySQL with Drizzle, payment providers and their webhooks, and AI APIs — and I ship on Vercel.",
  ],
  seeking:
    "I'm looking for full-stack and mobile app work — full-time, contract or freelance, remote or in Lagos — where thoughtful design and solid implementation are treated as partners.",
};
