import { education, experience, figures, profile, site, stack } from "@/content/site";
import styles from "./Profile.module.css";

export default function Profile() {
  return (
    <section id="profile" className={`band band-night ${styles.wrap}`}>
      <div className="shell">
        <header className={styles.head} data-reveal="pending">
          <p className="label">04 — Profile</p>
          <h2 className={`display ${styles.title}`}>Lagos-built. Full-stack. Phone-first.</h2>
        </header>

        <div className={styles.figures}>
          {figures.map((figure) => (
            <div key={figure.label}>
              <p className={`display ${styles.figureValue}`}>
                {figure.value}
                <span>{figure.unit}</span>
              </p>
              <p className={styles.figureLabel}>{figure.label}</p>
            </div>
          ))}
        </div>

        <div className={styles.grid}>
          <div className={styles.prose} data-reveal="pending">
            {profile.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p className={styles.seeking}>{profile.seeking}</p>
          </div>

          <aside className={styles.side} data-reveal="pending">
            <p className="label">Experience</p>
            {experience.map((item) => (
              <article key={item.org} className={styles.job}>
                <h3>{item.org}</h3>
                <p>
                  {item.role} · {item.period}
                </p>
                <p>{item.note}</p>
              </article>
            ))}
            <p className="label">Education</p>
            <p>
              {education.credential}
              <br />
              {education.school}
            </p>
            <p className="label">Open to</p>
            <p>
              {site.openTo.join(" · ")} · {site.workMode}
            </p>
          </aside>
        </div>

        <div className={styles.stack}>
          {stack.map((group) => (
            <section key={group.group}>
              <h3>{group.group}</h3>
              <dl>
                {group.items.map((item) => (
                  <div key={item.name}>
                    <dt>{item.name}</dt>
                    <dd>{item.note}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
