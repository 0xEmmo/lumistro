import { Instrument_Serif, Space_Grotesk, Space_Mono, Syncopate } from "next/font/google";

const display = Syncopate({
  subsets: ["latin"],
  weight: "700",
  variable: "--font-dune-display",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-dune-serif",
  display: "swap",
});

const body = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-dune-body",
  display: "swap",
});

const mono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-dune-mono",
  display: "swap",
});

export default function DuneLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} ${serif.variable} ${body.variable} ${mono.variable}`}>{children}</div>;
}
