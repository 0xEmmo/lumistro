export const site = {
  name: "Emmanuel Balogun",
  studio: "Lumistro",
  role: "Full-Stack & Mobile App Developer",
  email: "lumistrodev@gmail.com",
  url: "https://lumistro.vercel.app",
  revision: "2026.12",
  years: "3+",
  current: {
    title: "Full-Stack Developer",
    company: "dPay.ng",
    product: "OpinionMarket",
  },
  links: {
    github: "https://github.com/0xEmmo",
    linkedin: "https://www.linkedin.com/in/emmanuel-balogun-a40844440",
    instagram: "https://www.instagram.com/lumistro_/",
  },
} as const;

export const statement = {
  kicker: "ARRAKIS // LUMISTRO",
  headline: "EMMANUEL BALOGUN",
  roleLine: "FULL-STACK & MOBILE APP DEVELOPER",
  lede: "3+ years shipping production web and mobile products — React, Next.js, TypeScript, Node.js, React Native, tRPC, Postgres, and payments.",
};

export const capabilities = [
  {
    id: "01",
    title: "Full-Stack Web",
    body: "Product interfaces and the systems behind them. React, Next.js, TypeScript, Node.js, tRPC, and typed data from the database to the screen.",
    items: ["React", "Next.js", "TypeScript", "Node.js", "tRPC"],
  },
  {
    id: "02",
    title: "Mobile Apps",
    body: "Cross-platform mobile products with the same care as the web: navigation, offline states, and flows that hold up on a real phone.",
    items: ["React Native", "Mobile UI", "Offline-first", "App flows"],
  },
  {
    id: "03",
    title: "Real-Time & Payments",
    body: "Live data, checkout, and reconciliation. Supabase and Postgres, Paystack and Flutterwave, webhooks that treat the server as the source of truth.",
    items: ["Supabase", "Postgres", "Paystack", "Flutterwave", "Webhooks"],
  },
  {
    id: "04",
    title: "Interactive Craft",
    body: "Interfaces that respond. Motion, canvas, and GPU work used where they earn their place — not as decoration on a static page.",
    items: ["WebGL", "Canvas", "Motion", "Interaction"],
  },
] as const;
