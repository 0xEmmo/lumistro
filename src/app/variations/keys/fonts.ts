import { Martian_Mono, Rethink_Sans } from "next/font/google";

/** Typed text and keycap legends. Variable: weight 100–800, width 75–112.5. */
export const mono = Martian_Mono({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--k-mono",
  display: "swap",
});

/** Body copy. Variable: weight 400–800. */
export const sans = Rethink_Sans({
  subsets: ["latin"],
  variable: "--k-sans",
  display: "swap",
});
