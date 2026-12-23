"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import { getGsap, prefersReducedMotion, setLenis, getLenis } from "@/lib/motion";

export default function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    const { gsap, ScrollTrigger } = getGsap();
    if (prefersReducedMotion()) return;

    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.95, touchMultiplier: 1 });
    setLenis(lenis);
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      setLenis(null);
    };
  }, []);

  // A new page starts at its top, unless the URL points at a section.
  useEffect(() => {
    const { ScrollTrigger } = getGsap();
    const hash = window.location.hash;
    const lenis = getLenis();
    if (!hash) {
      if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
      else window.scrollTo(0, 0);
      const id = requestAnimationFrame(() => ScrollTrigger.refresh());
      return () => cancelAnimationFrame(id);
    }
    // Pinned sections add their scroll length only after layout, which moves
    // every anchor below them. Land on the section once that has settled.
    let cancelled = false;
    const land = () => {
      if (cancelled) return;
      ScrollTrigger.refresh();
      const el = document.querySelector<HTMLElement>(hash);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Lenis caches the page height; re-measure so it does not clamp short.
      lenis?.resize();
      if (lenis) lenis.scrollTo(top, { immediate: true, force: true });
      else window.scrollTo(0, top);
    };
    const t1 = window.setTimeout(land, 60);
    const t2 = window.setTimeout(land, 400);
    const t3 = window.setTimeout(land, 1000);
    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [pathname]);

  return null;
}
