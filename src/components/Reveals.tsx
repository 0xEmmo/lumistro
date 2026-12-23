"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Watches every [data-stretch] heading and [data-develop] image and flips it to
 * "in" the first time it is well inside the viewport. One observer for the page.
 */
export default function Reveals() {
  const pathname = usePathname();

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          if (el.hasAttribute("data-stretch")) el.setAttribute("data-stretch", "in");
          if (el.hasAttribute("data-develop")) el.setAttribute("data-develop", "in");
          io.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.15 },
    );

    const selector = '[data-stretch]:not([data-stretch="in"]), [data-develop]:not([data-develop="in"]):not([data-develop="manual"])';
    const scan = () => document.querySelectorAll<HTMLElement>(selector).forEach((el) => io.observe(el));

    scan();
    // Content that mounts later (filtered rows, client islands) is picked up too.
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);

  return null;
}
