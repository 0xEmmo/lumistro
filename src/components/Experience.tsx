import { experience } from "@/content/site";
import styles from "./Experience.module.css";

export default function Experience() {
  return (
    <ol className={styles.list}>
      {experience.map((job) => (
        <li key={job.company} className={styles.job}>
          <header className={styles.head} data-reveal="pending">
            <div className={styles.titles}>
              <p className={styles.period}>{job.period}</p>
              <h3 className={`serif ${styles.company}`}>
                {job.url ? (
                  <a href={job.url} target="_blank" rel="noreferrer">
                    {job.company}
                    <span aria-hidden="true"> ↗</span>
                  </a>
                ) : (
                  job.company
                )}
              </h3>
              <p className={styles.role}>
                {job.role}
                <span className={styles.dot} aria-hidden="true">·</span>
                {job.org ? `${job.org}, ${job.location}` : job.location}
              </p>
            </div>
            <p className={styles.summary}>{job.summary}</p>
          </header>

          <dl className={styles.figures} data-reveal="pending" style={{ "--reveal-delay": "80ms" } as React.CSSProperties}>
            {job.figures.map((f) => (
              <div key={f.label} className={styles.figure}>
                <dt className={`serif ${styles.value}`}>{f.value}</dt>
                <dd className={styles.figureLabel}>{f.label}</dd>
              </div>
            ))}
          </dl>

          <ul className={styles.highlights}>
            {job.highlights.map((h) => (
              <li key={h.area} className={styles.highlight} data-reveal="pending">
                <span className="label">{h.area}</span>
                <p>{h.body}</p>
              </li>
            ))}
          </ul>

          <ul className={styles.stack} aria-label="Stack">
            {job.stack.map((tech) => (
              <li key={tech}>{tech}</li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
