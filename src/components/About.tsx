import { about, capabilities, principles } from "@/content/site";
import styles from "./About.module.css";

export default function About() {
  return (
    <section id="about" className={styles.about} aria-labelledby="about-title">
      <div className={styles.top}>
        <h2 id="about-title" className={`display ${styles.title}`} data-stretch="">
          About
        </h2>
        <div className={styles.bio}>
          {about.map((p, i) => (
            <p key={i} className={i === 0 ? styles.first : undefined}>
              {p}
            </p>
          ))}
        </div>
      </div>

      <div className={styles.rules}>
        <h3 className={styles.subhead}>How I work</h3>
        <ul>
          {principles.map((p) => (
            <li key={p.rule}>
              <p className={styles.rule}>{p.rule}</p>
              <p className={styles.note}>{p.note}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.caps}>
        <h3 className={styles.subhead}>What I work with</h3>
        <div className={styles.capGrid}>
          {capabilities.map((c) => (
            <div key={c.area} className={styles.cap}>
              <h4 className={`display ${styles.area}`}>{c.area}</h4>
              <p className={styles.capSummary}>{c.summary}</p>
              <ul className={styles.tools}>
                {c.tools.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
