import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { existsSync } from "node:fs";
import path from "node:path";
import { directions } from "./directions";
import styles from "./index.module.css";

export const metadata: Metadata = { title: "Four design directions" };

function thumbFor(slug: string) {
  const file = path.join(process.cwd(), "public", "variations", "thumbs", `${slug}.webp`);
  return existsSync(file) ? `/variations/thumbs/${slug}.webp` : null;
}

export default function VariationsIndex() {
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Four directions for the portfolio</h1>
        <p className={styles.lede}>
          Each one is a working prototype of the opening and its main interaction, with a first look at the work,
          the OpinionMarket role and the contact details. Open them, try the interactions, then pick one to build out
          in full.
        </p>
      </header>
      <ol className={styles.grid}>
        {directions.map((d, i) => {
          const thumb = thumbFor(d.slug);
          return (
            <li key={d.slug} className={styles.item}>
              <Link href={`/variations/${d.slug}`} className={styles.card}>
                <span
                  className={styles.frame}
                  style={{ background: `linear-gradient(135deg, ${d.swatch[0]}, ${d.swatch[1]})` }}
                >
                  {thumb && (
                    <Image src={thumb} alt="" fill sizes="(max-width: 860px) 100vw, 50vw" className={styles.thumb} />
                  )}
                </span>
                <span className={styles.meta}>
                  <span className={styles.num}>{i + 1}</span>
                  <span className={styles.text}>
                    <span className={styles.name}>{d.name}</span>
                    <span className={styles.concept}>{d.concept}</span>
                    <span className={styles.interaction}>{d.interaction}</span>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
