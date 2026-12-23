import { Figtree, Funnel_Display } from "next/font/google";

/** Funnel Display carries the clock, the name and headings; Figtree carries the interface. */
export const funnel = Funnel_Display({
  subsets: ["latin", "latin-ext"],
  variable: "--os-display",
  display: "swap",
});

export const figtree = Figtree({
  subsets: ["latin", "latin-ext"],
  variable: "--os-ui",
  display: "swap",
});
