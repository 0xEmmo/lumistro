"use client";

import { useEffect, useRef, useState, ViewTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { projects, kindSingular } from "@/content/projects";
import { getGsap } from "@/lib/motion";
import styles from "./Reel.module.css";

const reel = projects.filter((p) => p.featured && p.image);

export default function Reel() {
  const sectionRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(1);

  useEffect(() => {
    const section = sectionRef.current;
    const track = trackRef.current;
    const viewport = viewportRef.current;
    if (!section || !track || !viewport) return;
    const { gsap, ScrollTrigger } = getGsap();
    const mm = gsap.matchMedia();

    // Desktop: the page scrolls the roll sideways.
    mm.add("(min-width: 1000px) and (prefers-reduced-motion: no-preference)", () => {
      const distance = () => track.scrollWidth - viewport.clientWidth;
      const tween = gsap.to(track, {
        x: () => -distance(),
        ease: "none",
        scrollTrigger: {
          trigger: viewport,
          start: "top top",
          end: () => `+=${distance()}`,
          pin: true,
          scrub: 0.6,
          invalidateOnRefresh: true,
          onUpdate: (self) => setFrame(1 + Math.round(self.progress * (reel.length - 1))),
        },
      });
      return () => tween.kill();
    });

    // Phones and tablets: a native swipe strip; track which frame is centred.
    mm.add("(max-width: 999px), (prefers-reduced-motion: reduce)", () => {
      const onScroll = () => {
        const list = track.firstElementChild as HTMLElement | null;
        const first = list?.firstElementChild as HTMLElement | null;
        if (!list || !first) return;
        const w = first.offsetWidth + parseFloat(getComputedStyle(list).columnGap || "0");
        setFrame(Math.min(reel.length, 1 + Math.round(viewport.scrollLeft / w)));
      };
      viewport.addEventListener("scroll", onScroll, { passive: true });
      return () => viewport.removeEventListener("scroll", onScroll);
    });

    const refresh = () => ScrollTrigger.refresh();
    window.addEventListener("load", refresh);
    return () => {
      window.removeEventListener("load", refresh);
      mm.revert();
    };
  }, []);

  return (
    <section ref={sectionRef} id="work" className={styles.reel} aria-labelledby="work-title">
      <div className={styles.head}>
        <h2 id="work-title" className={`display ${styles.title}`} data-stretch="">
          Selected work
        </h2>
        <p className={styles.intro}>
          Nine builds from the last year, from a ticketing platform to a GPU-drawn map. Open any frame for the problem,
          the decisions and what each one cost.
        </p>
      </div>

      <div ref={viewportRef} className={styles.viewport}>
        <p className={styles.counter} aria-hidden="true">
          <span>{String(frame).padStart(2, "0")}</span> of {String(reel.length).padStart(2, "0")}
        </p>
        <div ref={trackRef} className={styles.strip}>
          <ol className={styles.track}>
            {reel.map((p, i) => (
              <li key={p.slug} className={styles.frame}>
                <Link
                  href={`/work/${p.slug}`}
                  transitionTypes={["nav-forward"]}
                  className={styles.link}
                  data-cursor="Open"
                >
                  <span className={styles.edge} aria-hidden="true">
                    <span>LUMISTRO 400</span>
                    <span>
                      {String(i + 1).padStart(2, "0")}
                      <span className={styles.arrowGlyph}>▸</span>
                      {String(i + 1).padStart(2, "0")}A
                    </span>
                  </span>
                  <ViewTransition name={`shot-${p.slug}`} share="shot" default="none">
                    <span className={styles.plate}>
                      <Image
                        src={p.image!.src}
                        alt={p.image!.alt}
                        width={p.image!.width}
                        height={p.image!.height}
                        sizes="(min-width: 1000px) 52vw, 84vw"
                        data-develop=""
                      />
                    </span>
                  </ViewTransition>
                  <span className={styles.caption}>
                    <span className={`display ${styles.name}`}>{p.name}</span>
                    <span className={styles.tagline}>{p.tagline}</span>
                    <span className={styles.kind}>
                      {kindSingular[p.kind]}, {p.year}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
