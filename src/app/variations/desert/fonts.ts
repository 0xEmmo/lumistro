import { Hanken_Grotesk, Syncopate } from "next/font/google";

/** Wide, monumental display type for the name and section titles. */
export const syncopate = Syncopate({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-dd-display",
  display: "swap",
});

/** A plain, sturdy grotesk for everything you read. */
export const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-dd-body",
  display: "swap",
});
