import type { Metadata } from "next";
import DesertPage from "./DesertPage";

export const metadata: Metadata = { title: "Deep Desert" };

export default function Page() {
  return <DesertPage />;
}
