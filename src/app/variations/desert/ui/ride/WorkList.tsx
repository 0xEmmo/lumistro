import type { ProjectInfo } from "../../_scene/core/types";
import SandImage from "../../SandImage";
import styles from "../../desert.module.css";
import s from "../../ride.module.css";

/*
 * The list view of the work: every project as real text and links, featured ones with their screenshots. It is the
 * server render, the no-WebGL and reduced-motion view, and the visitor's choice from the Ride/List toggle.
 */

const shortStack = (stack: string[]) =>
  stack
    .slice(0, 3)
    .map((x) => x.replace(/\s*\(.*?\)/g, ""))
    .join(", ");

export default function WorkList({ featured, rest }: { featured: ProjectInfo[]; rest: ProjectInfo[] }) {
  return (
    <div className={s.list}>
      <ul className={styles.projects}>
        {featured.map((p) => (
          <li key={p.slug} className={styles.project}>
            {p.image && (
              <SandImage
                src={p.image.src}
                alt={p.image.alt}
                width={p.image.width}
                height={p.image.height}
                sizes="(max-width: 720px) 92vw, (max-width: 1100px) 46vw, 31vw"
              />
            )}
            <div>
              <h3 className={styles.projectName}>{p.name}</h3>
              <p className={styles.tagline}>{p.tagline}</p>
              <p className={styles.stack}>{shortStack(p.stack)}</p>
              <p className={styles.projectLinks}>
                <a className={styles.textLink} href={p.href}>
                  Case study<span className={styles.srOnly}>: {p.name}</span>
                </a>
                {p.live && (
                  <a className={styles.textLink} href={p.live} target="_blank" rel="noopener noreferrer">
                    Live site<span className={styles.srOnly}>: {p.name}</span>
                  </a>
                )}
                {p.repo && (
                  <a className={styles.textLink} href={p.repo} target="_blank" rel="noopener noreferrer">
                    Source<span className={styles.srOnly}>: {p.name}</span>
                  </a>
                )}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <section className={s.more} aria-labelledby="dd-more-work">
          <h3 id="dd-more-work" className={s.moreTitle}>
            More work
          </h3>
          <ul className={s.moreList}>
            {rest.map((p) => (
              <li key={p.slug}>
                <a className={s.moreLink} href={p.href}>
                  <span className={s.moreName}>{p.name}</span>
                  <span className={s.moreTag}>{p.tagline}</span>
                  <span className={styles.srOnly}> (case study)</span>
                </a>
                <p className={s.moreMeta}>
                  <span>{p.category}</span>
                  {p.live && (
                    <a className={s.moreSub} href={p.live} target="_blank" rel="noopener noreferrer">
                      Live site<span className={styles.srOnly}>: {p.name}</span>
                    </a>
                  )}
                  {p.repo && (
                    <a className={s.moreSub} href={p.repo} target="_blank" rel="noopener noreferrer">
                      Source<span className={styles.srOnly}>: {p.name}</span>
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
