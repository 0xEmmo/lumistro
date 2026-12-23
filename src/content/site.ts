export const site = {
  name: "Emmanuel Balogun",
  firstName: "Emmanuel",
  lastName: "Balogun",
  role: "Full-Stack & Mobile App Developer",
  roleShort: "Web & mobile app developer",
  location: "Lagos, Nigeria",
  timezone: "Africa/Lagos",
  email: "lumistrodev@gmail.com",
  url: "https://lumistro.vercel.app",
  availability: "Open to full-stack and mobile roles",
  links: {
    github: { label: "GitHub", handle: "0xEmmo", href: "https://github.com/0xEmmo" },
    linkedin: { label: "LinkedIn", handle: "Emmanuel Balogun", href: "https://www.linkedin.com/in/emmanuel-balogun-a40844440" },
    instagram: { label: "Instagram", handle: "lumistro_", href: "https://www.instagram.com/lumistro_/" },
  },
} as const;

export const intro = {
  headline: "I build web and mobile products, from the first screen to the server behind it.",
  lede: "I design and build products end to end: the interface, the API and data behind it, payments, and the release to the web, the App Store and Google Play.",
  statement:
    "I'm currently a full-stack developer at OpinionMarket, a dPay.ng product, where I built the iOS and Android app and work across the web platform, the API and the internal tools. I've also shipped my own products in event ticketing, public transit, food ordering and group savings, and each one is written up with the problem, the decisions and the trade-offs.",
};

export type Experience = {
  company: string;
  employer: string;
  role: string;
  period: string;
  location: string;
  summary: string;
  links: { label: string; href: string; note: string }[];
  figures: { value: string; label: string }[];
  work: { title: string; body: string }[];
  stack: string[];
};

export const experience: Experience = {
  company: "OpinionMarket",
  employer: "dPay.ng",
  role: "Full-Stack Developer",
  period: "November 2026 to now",
  location: "Lagos, full-time",
  summary:
    "OpinionMarket is a Nigerian prediction market: people trade on the outcome of real events in sports, politics and entertainment. I work across the whole product, including the website, the admin tools, the Node API and the iOS and Android app.",
  links: [
    { label: "opinionmarket.ng", href: "https://www.opinionmarket.ng", note: "The live product" },
    { label: "Market Floor prototype", href: "https://opinionmarket-landing.vercel.app", note: "The front-end prototype I built before joining" },
  ],
  figures: [
    { value: "600+", label: "commits across the web, mobile and API code" },
    { value: "3", label: "platforms I ship to: the web, iOS and Android" },
    { value: "#1", label: "contributor to both the website and the API" },
  ],
  work: [
    {
      title: "The mobile app",
      body: "I built the iOS and Android app myself in React Native and Expo. It has Privy and Apple sign-in, deposits that hand you back to the app, account deletion with a 30-day grace period, and the reporting and blocking tools the app stores ask for. Fixes go out over the air with Expo Updates, on separate production and preview channels.",
    },
    {
      title: "Challenge",
      body: "I designed and built Challenge, the head-to-head mode, across web, mobile and server. You can challenge a friend on any market, take an open challenge, join a group pool that splits the pot, ask for a rematch and share the result card. Free credit is checked so one phone, device, bank account or ID can only claim it once.",
    },
    {
      title: "The API",
      body: "On the Express, Postgres and Drizzle API I added OPay deposits next to Flutterwave, idempotency keys, per-user rate limits, a job that clears stuck deposits, tests for the pricing engine and the security fixes we made before launch.",
    },
    {
      title: "Admin and operations",
      body: "The team runs the business from tools I built: KYC review with report counts, staff roles for markets, customer care and finance, referral tracking, pinned featured markets and a finance and growth report that compares each period with the one before.",
    },
  ],
  stack: ["React Native", "Expo", "Next.js", "TypeScript", "Node.js", "Express", "PostgreSQL", "Drizzle ORM", "Redis", "Privy", "TanStack Query"],
};

export const capabilities = [
  {
    area: "Web",
    summary: "Fast, accessible interfaces that hold up on a mid-range phone and a slow network.",
    tools: ["React", "Next.js", "TypeScript", "Tailwind CSS", "Vite", "three.js and WebGPU", "PWA and offline"],
  },
  {
    area: "Mobile",
    summary: "One TypeScript codebase for iOS and Android, through review and into both stores.",
    tools: ["React Native", "Expo Router", "EAS Build and Submit", "Expo Updates", "Apple sign-in", "Secure storage"],
  },
  {
    area: "Backend",
    summary: "APIs and data models where the server, not the browser, decides what is true.",
    tools: ["Node.js", "Express", "PostgreSQL", "Neon", "Supabase", "Drizzle", "tRPC", "Redis"],
  },
  {
    area: "Payments and delivery",
    summary: "Money verified on the server, webhooks reconciled and releases you can roll back.",
    tools: ["Paystack", "Flutterwave", "OPay", "Webhooks", "Vercel", "GitHub Actions", "Vitest and Playwright"],
  },
];

export const principles = [
  { rule: "Make the first screen useful.", note: "Someone should know what the product is and what to do next before any animation finishes." },
  { rule: "Build for the phone people actually own.", note: "I start from a mid-range Android on a patchy network, then scale up." },
  { rule: "The server decides.", note: "Prices, payments and permissions are checked where a modified client cannot change them." },
  { rule: "A failure should say what to do next.", note: "Empty, offline and error states are screens too, and they get the same care." },
];

export const about = [
  "I'm Emmanuel Balogun, a full-stack and mobile app developer based in Lagos, Nigeria. I work across the whole product: interface design, React and React Native front ends, Node.js and PostgreSQL back ends, payments and deployment.",
  "At OpinionMarket I own the mobile app end to end and contribute across the website, the API and the admin tools the team runs the business on. Outside that role I've built and shipped products for event ticketing, public transit, restaurants and group savings.",
];
