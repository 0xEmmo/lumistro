import { Archivo } from "next/font/google";

/** One family for everything: ultra-condensed black for the poster type, extended for names, normal for text. */
export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});
