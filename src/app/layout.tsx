import type { Metadata } from "next";
import { Instrument_Serif, Space_Grotesk, Space_Mono, Syncopate } from "next/font/google";
import { site, statement } from "@/content/site";
import RevealEngine from "@/components/RevealEngine";
import "./globals.css";

const syncopate = Syncopate({
  subsets: ["latin"],
  weight: ["700"],
  variable: "--font-syncopate",
  display: "swap",
});

const instrument = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["italic", "normal"],
  variable: "--font-instrument",
  display: "swap",
});

const grotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-grotesk",
  display: "swap",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.studio} — ${site.name}`,
    template: `%s — ${site.studio}`,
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
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    title: `${site.studio} — ${site.name}`,
    description: statement.headline,
    siteName: site.studio,
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.studio} — ${site.name}`,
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
    <html
      lang="en"
      className={`${syncopate.variable} ${instrument.variable} ${grotesk.variable} ${spaceMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <main id="main">{children}</main>
        <RevealEngine />
      </body>
    </html>
  );
}
