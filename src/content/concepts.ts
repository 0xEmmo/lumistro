export const ROLE = "Full-Stack & Mobile App Developer";

export const CONTACTS = {
  email: "lumistrodev@gmail.com",
  github: "https://github.com/0xEmmo",
  linkedin: "https://www.linkedin.com/in/emmanuel-balogun-a40844440",
  instagram: "https://www.instagram.com/lumistro_/",
} as const;

export type FeaturedProject = {
  slug: string;
  index: string;
  name: string;
  short: string;
  role: string;
  stack: string;
  summary: string;
  live: string;
  prototype?: string;
  desktop: string;
  mobile: string;
};

export const FEATURED: FeaturedProject[] = [
  {
    slug: "opinionmarket",
    index: "01",
    name: "OpinionMarket",
    short: "OPINIONMARKET",
    role: "Web + mobile app · dPay.ng",
    stack: "Prediction markets · React · Mobile",
    summary:
      "Prediction markets platform at dPay.ng. Web and mobile app work, from market floor to live trading screens.",
    live: "https://www.opinionmarket.ng",
    prototype: "https://opinionmarket-landing.vercel.app",
    desktop: "/work/opinionmarket.webp",
    mobile: "/work/opinionmarket-m.webp",
  },
  {
    slug: "board",
    index: "02",
    name: "Board",
    short: "BOARD",
    role: "Public transit routes and fares",
    stack: "Next.js · TypeScript · Neon Postgres",
    summary:
      "Public transit routes and fares web app. Mark where you stand, pick a destination, and get the real shelter, fare and what to shout.",
    live: "https://board-lagos.vercel.app",
    desktop: "/work/board.webp",
    mobile: "/work/board-m.webp",
  },
  {
    slug: "lagos-live",
    index: "03",
    name: "Lagos Live",
    short: "LAGOS LIVE",
    role: "Event ticketing platform",
    stack: "Next.js · PWA · Offline QR",
    summary:
      "Event ticketing platform with offline QR check-in. Guests buy, hosts get paid, door staff keep scanning when the network drops.",
    live: "https://www.lagoslive.com.ng",
    desktop: "/work/lagos-live.webp",
    mobile: "/work/lagos-live-m.webp",
  },
  {
    slug: "foodician",
    index: "04",
    name: "Foodician",
    short: "FOODICIAN",
    role: "Restaurant ordering and delivery",
    stack: "Next.js · PWA · Realtime kitchen",
    summary:
      "Restaurant ordering, kitchen display and rider delivery app. Installable PWA from first tap to the rider at the door.",
    live: "https://treatsbyfoodician.com.ng/",
    desktop: "/work/foodician.webp",
    mobile: "/work/foodician-m.webp",
  },
];

export const CONCEPTS = [
  { href: "/concepts/dune", id: "dune", label: "01 ARRAKIS" },
  { href: "/concepts/orbit", id: "orbit", label: "02 ORBIT" },
  { href: "/concepts/console", id: "console", label: "03 CONSOLE" },
  { href: "/concepts/press", id: "press", label: "04 PRESS" },
] as const;
