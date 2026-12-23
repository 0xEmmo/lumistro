import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Anybody, Literata } from "next/font/google";
import { site, intro } from "@/content/site";
import SmoothScroll from "@/components/SmoothScroll";
import Nav from "@/components/Nav";
import Cursor from "@/components/Cursor";
import Reveals from "@/components/Reveals";
import Footer from "@/components/Footer";

const anybody = Anybody({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-anybody",
  display: "swap",
});

const literata = Literata({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-literata",
  display: "swap",
});

const title = `${site.name}, ${site.role}`;

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: title, template: `%s | ${site.name}` },
  description: intro.lede,
  authors: [{ name: site.name, url: site.links.github.href }],
  keywords: [
    "Emmanuel Balogun",
    "full-stack developer",
    "mobile app developer",
    "React Native",
    "Expo",
    "Next.js",
    "TypeScript",
    "Lagos",
    "Nigeria",
    "OpinionMarket",
  ],
  openGraph: {
    type: "website",
    locale: "en_NG",
    title,
    description: intro.lede,
    siteName: site.name,
  },
  twitter: { card: "summary_large_image", title, description: intro.lede },
};

export const viewport: Viewport = {
  themeColor: "#0b1526",
  colorScheme: "dark",
};

/** Arms motion before first paint, so nothing renders visible and then hides. */
const motionScript = `try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${anybody.variable} ${literata.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: motionScript }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <SmoothScroll />
        <Nav />
        <main id="main">{children}</main>
        <Footer />
        <Cursor />
        <Reveals />
      </body>
    </html>
  );
}
