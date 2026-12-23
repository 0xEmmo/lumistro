import type { Metadata } from "next";
import Pass from "./Pass";

export const metadata: Metadata = { title: "Backstage Pass" };

export default function Page() {
  return <Pass />;
}
