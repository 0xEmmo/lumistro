import type { Metadata } from "next";
import DuneExperience from "@/components/concepts/dune/DuneExperience";
import { ROLE } from "@/content/concepts";

export const metadata: Metadata = {
  title: `Arrakis — ${ROLE}`,
  description: "Built to outlast the storm. Interactive Arrakis concept for Emmanuel Balogun.",
};

export default function DunePage() {
  return <DuneExperience />;
}
