import type { Metadata, Viewport } from "next";
import LumiOS from "./LumiOS";

export const metadata: Metadata = { title: "LumiOS" };

export const viewport: Viewport = {
  themeColor: [
    { media: "(max-width: 600px)", color: "#2a0f3d" },
    { color: "#d9d4e2" },
  ],
};

export default function Page() {
  return <LumiOS />;
}
