import { Space_Grotesk, Space_Mono, VT323 } from "next/font/google";

const body = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-console-body",
  display: "swap",
});

const mono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-console-mono",
  display: "swap",
});

const crt = VT323({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-console-crt",
  display: "swap",
});

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${body.variable} ${mono.variable} ${crt.variable}`}>{children}</div>;
}
