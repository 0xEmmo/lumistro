import type { Metadata, Viewport } from "next";
import KeysExperience from "./KeysExperience";

export const metadata: Metadata = { title: "Keys" };

export const viewport: Viewport = { themeColor: "#dce6ee", colorScheme: "light" };

export default function Page() {
  return <KeysExperience />;
}
