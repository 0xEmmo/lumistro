import Image from "next/image";
import { experience, intro, site } from "@/content/site";
import { featuredProjects } from "@/content/projects";
import Scene from "./Scene";
import HeroControls from "./HeroControls";
import SandImage from "./SandImage";
import CopyEmail from "./CopyEmail";
import TitleFade from "./TitleFade";
import { hanken, syncopate } from "./fonts";
import styles from "./desert.module.css";

const firstSentence = (s: string) => s.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? s;
const shortStack = (stack: string[]) =>
  stack
    .slice(0, 3)
    .map((s) => s.replace(/\s*\(.*?\)/g, ""))
    .join(", ");

export default function DesertPage() {
  return (
    <div className={`${styles.root} ${syncopate.variable} ${hanken.variable}`} data-variation="desert">
      <Scene />
      <div className={styles.content}>
        <section className={styles.hero} data-scene-stop="hero" aria-labelledby="dd-name">
          <header className={styles.bar} data-scene-avoid>
            <p className={styles.status}>{site.availability}</p>
            <nav className={styles.nav} aria-label="Sections">
              <a href="#experience">Experience</a>
              <a href="#work">Work</a>
              <a href="#contact">Contact</a>
            </nav>
          </header>

          <TitleFade>
            <h1 id="dd-name" className={styles.name} data-scene-avoid>
              <span>{site.firstName}</span>
              <span>{site.lastName}</span>
            </h1>
            <p className={styles.role} data-scene-avoid>
              {site.role}
            </p>
            <p className={styles.now} data-scene-avoid>
              Full-stack developer at {experience.company} ({experience.employer}), working across the website, the API and
              the iOS and Android app.
            </p>
            <div className={styles.ctas} data-scene-avoid>
              <a className={`${styles.btn} ${styles.btnSolid}`} href="#work">
                See the work
              </a>
              <a className={`${styles.btn} ${styles.btnLine}`} href={`mailto:${site.email}`}>
                Email me
              </a>
            </div>
          </TitleFade>

          <HeroControls />
        </section>

        <section id="experience" className={`${styles.section} ${styles.experience}`} data-scene-stop="experience" aria-labelledby="dd-exp">
          <div className={styles.expText}>
            <h2 id="dd-exp" className={styles.sectionTitle}>
              Experience
            </h2>
            <p className={styles.expRole}>
              {experience.role}, {experience.company}
            </p>
            <p className={styles.expMeta}>
              {experience.employer}. {experience.period}. {experience.location}.
            </p>
            <p className={styles.expSummary}>{experience.summary}</p>
            <dl className={styles.figures}>
              {experience.figures.map((f) => (
                <div key={f.label}>
                  <dt>{f.value}</dt>
                  <dd>{f.label}</dd>
                </div>
              ))}
            </dl>
            <ul className={styles.workItems}>
              {experience.work.map((w) => (
                <li key={w.title}>
                  <h3>{w.title}</h3>
                  <p>{firstSentence(w.body)}</p>
                </li>
              ))}
            </ul>
            <p className={styles.expLinks}>
              {experience.links.map((l) => (
                <a key={l.href} className={styles.textLink} href={l.href} target="_blank" rel="noopener noreferrer">
                  {l.label}
                  <span className={styles.linkNote}>{l.note}</span>
                </a>
              ))}
            </p>
          </div>
          <figure className={styles.shots}>
            <div className={styles.browser}>
              <Image
                src="/work/opinionmarket.webp"
                width={1440}
                height={900}
                sizes="(max-width: 980px) 92vw, 52vw"
                alt="The OpinionMarket website, where people trade on the outcome of real events"
              />
            </div>
            <div className={styles.phone}>
              <Image
                src="/work/opinionmarket-m.webp"
                width={585}
                height={1266}
                sizes="(max-width: 980px) 30vw, 14vw"
                alt="The OpinionMarket app on a phone"
              />
            </div>
            <figcaption className={styles.shotsCaption}>The OpinionMarket website and the iOS and Android app.</figcaption>
          </figure>
        </section>

        <section id="work" className={`${styles.section} ${styles.work}`} data-scene-stop="work" aria-labelledby="dd-work">
          <div className={styles.workHead}>
            <h2 id="dd-work" className={styles.sectionTitle}>
              Work
            </h2>
            <p>{intro.lede} Nine of the products I have shipped, each with a written case study.</p>
          </div>
          <ul className={styles.projects}>
            {featuredProjects.map((p) => (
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
                    <a className={styles.textLink} href={`/work/${p.slug}`}>
                      Case study<span className={styles.srOnly}>: {p.name}</span>
                    </a>
                    {p.links.live && (
                      <a className={styles.textLink} href={p.links.live} target="_blank" rel="noopener noreferrer">
                        Live site<span className={styles.srOnly}>: {p.name}</span>
                      </a>
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section id="contact" className={`${styles.section} ${styles.contact}`} data-scene-stop="contact" aria-labelledby="dd-contact">
          <div className={styles.contactInner}>
            <h2 id="dd-contact" className={styles.sectionTitle}>
              Contact
            </h2>
            <p className={styles.contactLede}>{site.availability}. Email is the quickest way to reach me.</p>
            <a className={styles.email} href={`mailto:${site.email}`}>
              {site.email}
            </a>
            <div className={styles.contactRow}>
              <CopyEmail email={site.email} />
              <ul className={styles.social}>
                {Object.values(site.links).map((l) => (
                  <li key={l.href}>
                    <a className={styles.textLink} href={l.href} target="_blank" rel="noopener noreferrer">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <p className={styles.foot}>
              <span>
                © 2026 {site.name}. {site.location}.
              </span>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
