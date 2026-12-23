import type { Metadata } from "next";
import ConsoleExperience from "@/components/concepts/console/ConsoleExperience";
import { ROLE } from "@/content/concepts";

export const metadata: Metadata = {
  title: `Console — ${ROLE}`,
  description: "Press play on the work. Interactive Console concept for Emmanuel Balogun.",
};

export default function ConsolePage() {
  return <ConsoleExperience />;
}
