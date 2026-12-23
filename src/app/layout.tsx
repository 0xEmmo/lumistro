import type { Metadata } from "next";
import { Anton, Fraunces, IBM_Plex_Mono, Outfit } from "next/font/google";
import { site, statement } from "@/content/site";
import Masthead from "@/components/Masthead";
import Colophon from "@/components/Colophon";
import CommandPalette from "@/components/CommandPalette";
import RevealEngine from "@/components/RevealEngine";
import "./globals.css";

const display = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
  display: "swap",
});

const serif = Fraunces({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

const sans = Outfit({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} — ${site.role}`,
    template: `%s — ${site.name}`,
  },
  description: statement.lede,
  authors: [{ name: site.name, url: site.links.github }],
  keywords: [
    "Emmanuel Balogun",
    "Lumistro",
    "full-stack developer",
    "mobile app developer",
    "React",
    "TypeScript",
    "Next.js",
    "Lagos",
    "Nigeria",
  ],
  openGraph: {
    type: "website",
    locale: "en_NG",
    title: `${site.name} — ${site.role}`,
    description: statement.headline,
    siteName: site.studio,
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.name} — ${site.role}`,
    description: statement.headline,
  },
};

const bootScript = `
(function(){
  try {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.setAttribute('data-reveal-ready', '');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${serif.variable} ${sans.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Masthead />
        <main id="main">{children}</main>
        <Colophon />
        <CommandPalette />
        <RevealEngine />
      </body>
    </html>
  );
}
