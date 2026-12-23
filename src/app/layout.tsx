import type { Metadata } from "next";
import { IBM_Plex_Mono, Newsreader } from "next/font/google";
import { site, statement } from "@/content/site";
import SiteChrome from "@/components/concepts/SiteChrome";
import "./globals.css";

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const serif = Newsreader({
  subsets: ["latin"],
  weight: ["200", "300", "400", "500"],
  style: ["normal", "italic"],
  variable: "--font-serif",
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
    "full-stack developer",
    "mobile app developer",
    "React",
    "TypeScript",
    "Next.js",
  ],
  openGraph: {
    type: "website",
    locale: "en_NG",
    title: `${site.name} — ${site.role}`,
    description: statement.headline,
    siteName: site.name,
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.name} — ${site.role}`,
    description: statement.headline,
  },
};

const themeScript = `
(function(){
  try {
    var t = localStorage.getItem('theme');
    if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'blueprint' : 'paper';
    document.documentElement.setAttribute('data-theme', t);
    if (localStorage.getItem('grid') === 'off') document.documentElement.setAttribute('data-grid', 'off');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.setAttribute('data-reveal-ready', '');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="paper" className={`${mono.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <SiteChrome>{children}</SiteChrome>
      </body>
    </html>
  );
}
