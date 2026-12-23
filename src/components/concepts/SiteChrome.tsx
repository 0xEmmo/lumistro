"use client";

import { usePathname } from "next/navigation";
import Masthead from "@/components/Masthead";
import Colophon from "@/components/Colophon";
import ScrollRule from "@/components/ScrollRule";
import CoordReadout from "@/components/CoordReadout";
import RevealEngine from "@/components/RevealEngine";

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const concepts = pathname === "/" || pathname.startsWith("/concepts");

  if (concepts) {
    return <>{children}</>;
  }

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Masthead />
      <main id="main">{children}</main>
      <Colophon />
      <ScrollRule />
      <CoordReadout />
      <RevealEngine />
    </>
  );
}
