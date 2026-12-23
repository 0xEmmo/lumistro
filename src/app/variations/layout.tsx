import type { Metadata } from "next";
import Switcher from "./Switcher";

export const metadata: Metadata = {
  title: "Design directions",
  robots: { index: false, follow: false },
};

/** Preview shell for the design directions: no site chrome, plus a switcher between them. */
export default function VariationsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-lab>
      {children}
      <Switcher />
    </div>
  );
}
