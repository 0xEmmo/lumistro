import type { Metadata } from "next";
import OrbitExperience from "@/components/concepts/orbit/OrbitExperience";
import { ROLE } from "@/content/concepts";

export const metadata: Metadata = {
  title: `Orbit — ${ROLE}`,
  description: "Products that work on every screen. Interactive Orbit concept for Emmanuel Balogun.",
};

export default function OrbitPage() {
  return <OrbitExperience />;
}
