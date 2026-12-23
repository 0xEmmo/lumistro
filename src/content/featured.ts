export type FeaturedProject = {
  index: string;
  slug: string;
  name: string;
  kicker: string;
  summary: string;
  year: string;
  role: string;
  stack: string[];
  live: string;
  prototype?: string;
  desktop: { src: string; width: number; height: number; alt: string };
  mobile?: { src: string; width: number; height: number; alt: string };
};

export const featuredWork: FeaturedProject[] = [
  {
    index: "01",
    slug: "opinionmarket",
    name: "OpinionMarket",
    kicker: "Prediction markets · Web & mobile",
    summary:
      "Real-world prediction markets platform at dPay.ng. Full-stack and mobile app engineering across the live floor and the Market Floor prototype.",
    year: "2026",
    role: "Full-Stack & Mobile App Developer",
    stack: ["Next.js", "React", "TypeScript", "Mobile-first UI"],
    live: "https://www.opinionmarket.ng",
    prototype: "https://opinionmarket-landing.vercel.app",
    desktop: {
      src: "/work/opinionmarket.webp",
      width: 1440,
      height: 900,
      alt: "OpinionMarket live product with featured markets, Yes/No prices and recent trades",
    },
    mobile: {
      src: "/work/opinionmarket-m.webp",
      width: 390,
      height: 844,
      alt: "OpinionMarket on a phone with featured markets and bottom navigation",
    },
  },
  {
    index: "02",
    slug: "board",
    name: "Board",
    kicker: "Transit · Web platform",
    summary:
      "Public transit route and fare guide. Next.js, TypeScript and Neon Postgres — fastest, cheapest and alternative routes with street-level boarding steps.",
    year: "2026",
    role: "Full-Stack & Mobile App Developer",
    stack: ["Next.js", "TypeScript", "Neon Postgres"],
    live: "https://board-lagos.vercel.app",
    desktop: {
      src: "/work/board.webp",
      width: 1440,
      height: 900,
      alt: "Board desktop map of Lagos transit with a route sheet for Oshodi to CMS / Marina",
    },
    mobile: {
      src: "/work/board-m.webp",
      width: 390,
      height: 844,
      alt: "Board on a phone with from/to fields, map filters and route results",
    },
  },
  {
    index: "03",
    slug: "lagos-live",
    name: "Lagos Live",
    kicker: "Events · Ticketing PWA",
    summary:
      "Event ticketing and offline QR check-in. Guests buy through Paystack, hosts run payouts, and door staff keep scanning when the venue network drops.",
    year: "2026",
    role: "Full-stack developer",
    stack: ["Next.js", "TypeScript", "Supabase", "Paystack"],
    live: "https://www.lagoslive.com.ng",
    desktop: {
      src: "/work/lagos-live.webp",
      width: 1440,
      height: 900,
      alt: "Lagos Live homepage: What’s happening in Lagos, event search and featured nights",
    },
    mobile: {
      src: "/work/lagos-live-m.webp",
      width: 390,
      height: 844,
      alt: "Lagos Live on a phone with search, explore events and bottom navigation",
    },
  },
  {
    index: "04",
    slug: "foodician",
    name: "Foodician",
    kicker: "Restaurant · Ordering PWA",
    summary:
      "End-to-end restaurant ordering, kitchen display and rider delivery. Customers pay with Flutterwave; kitchen and rider screens update live.",
    year: "2026",
    role: "Full-stack developer",
    stack: ["Next.js", "React 19", "Supabase", "Flutterwave"],
    live: "https://treatsbyfoodician.com.ng/",
    desktop: {
      src: "/work/foodician.webp",
      width: 1440,
      height: 900,
      alt: "Treats by Foodician ordering app sign-in on desktop",
    },
    mobile: {
      src: "/work/foodician-m.webp",
      width: 390,
      height: 844,
      alt: "Treats by Foodician on a phone with sign-in and bottom navigation",
    },
  },
];

export const featuredSlugs = new Set(featuredWork.map((project) => project.slug));
