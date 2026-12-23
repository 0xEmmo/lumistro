"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { experience } from "@/content/site";
import { getGsap, prefersReducedMotion } from "@/lib/motion";
import styles from "./Now.module.css";

export default function Now() {
  const devicesRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const x = experience;

  useEffect(() => {
    if (prefersReducedMotion() || !devicesRef.current || !phoneRef.current) return;
    const { gsap } = getGsap();
    const tween = gsap.fromTo(
      phoneRef.current,
      { yPercent: 18, rotate: -4 },
      {
        yPercent: -14,
        rotate: 2,
        ease: "none",
        scrollTrigger: { trigger: devicesRef.current, start: "top bottom", end: "bottom top", scrub: true },
      },
    );
    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
    };
  }, []);

  return (
    <section id="now" className={styles.now} aria-labelledby="now-title">
      <div className={styles.head}>
        <p className={styles.lead}>
          Since November 2026 I&apos;ve worked full-time at {x.employer} as a {x.role.toLowerCase()}, building
        </p>
        <h2 id="now-title" className={`display ${styles.title}`} data-stretch="">
          {x.company}
        </h2>
      </div>

      <div className={styles.grid}>
        <div className={styles.copy}>
          <p className={styles.summary}>{x.summary}</p>

          <dl className={styles.figures}>
            {x.figures.map((f) => (
              <div key={f.label}>
                <dt className="display">{f.value}</dt>
                <dd>{f.label}</dd>
              </div>
            ))}
          </dl>

          <ul className={styles.doors}>
            {x.links.map((l) => (
              <li key={l.href}>
                <a href={l.href} target="_blank" rel="noreferrer" className={styles.door} data-cursor="Visit">
                  <span className={styles.doorLabel}>{l.label}</span>
                  <span className={styles.doorNote}>{l.note}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div ref={devicesRef} className={styles.devices}>
          <figure className={styles.desktop}>
            <Image
              src="/work/opinionmarket.webp"
              alt="The OpinionMarket website: a featured market asking who will win the 2027 Abia governorship election, with a 49% chance line chart, live trades and a trending markets list"
              width={1440}
              height={900}
              sizes="(min-width: 1000px) 46vw, 92vw"
              data-develop=""
            />
          </figure>
          <div ref={phoneRef} className={styles.phone}>
            <Image
              src="/work/opinionmarket-m.webp"
              alt="OpinionMarket on a phone: a featured technology market with a 40% chance, and a bottom bar with Home, Challenge, Portfolio and Account"
              width={585}
              height={1266}
              sizes="(min-width: 1000px) 15vw, 38vw"
              data-develop=""
            />
          </div>
          <p className={styles.caption}>opinionmarket.ng on desktop and on a phone.</p>
        </div>
      </div>

      <div className={styles.workHead}>
        <h3 className={styles.workTitle}>What I&apos;ve built there</h3>
        <p className={styles.period}>
          {x.period}, {x.location}
        </p>
      </div>
      <ul className={styles.work}>
        {x.work.map((w) => (
          <li key={w.title} className={styles.item}>
            <h4 className={styles.itemTitle}>{w.title}</h4>
            <p>{w.body}</p>
          </li>
        ))}
      </ul>
      <p className={styles.stack}>Built with {x.stack.slice(0, -1).join(", ")} and {x.stack.at(-1)}.</p>
    </section>
  );
}
