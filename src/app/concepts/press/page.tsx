import type { Metadata } from "next";
import PressExperience from "@/components/concepts/press/PressExperience";
import { ROLE } from "@/content/concepts";

export const metadata: Metadata = {
  title: `Press — ${ROLE}`,
  description: "From interface to infrastructure. Interactive Press concept for Emmanuel Balogun.",
};

export default function PressPage() {
  return <PressExperience />;
}
