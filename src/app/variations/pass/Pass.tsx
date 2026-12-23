import Image from "next/image";
import { about, capabilities, experience, intro, site } from "@/content/site";
import { featuredProjects, projects, type Project } from "@/content/projects";
import Backdrop from "./Backdrop";
import Contact from "./Contact";
import Hero from "./Hero";
import Laminate from "./Laminate";
import Lineup, { type LineupItem } from "./Lineup";
import Tags from "./Tags";
import type { BadgeCopy } from "./_scene/textures";
import { archivo } from "./fonts";
import styles from "./pass.module.css";

const toItem = (p: Project): LineupItem => ({
  slug: p.slug,
  name: p.name,
  tagline: p.tagline,
  year: p.year,
  live: p.links.live,
  image: p.image ? { src: p.image.src, width: p.image.width, height: p.image.height, alt: p.image.alt } : undefined,
});

const sentenceCase = (text: string) => text.charAt(0) + text.slice(1).toLowerCase();

const links = [site.links.github, site.links.linkedin, site.links.instagram];

const badge: BadgeCopy = {
  first: site.firstName,
  last: site.lastName,
  role: sentenceCase(site.role),
  company: `${experience.company} at ${experience.employer}`,
  location: site.location,
  email: site.email,
  site: site.url.replace(/^https?:\/\//, ""),
  links: links.map((l) => ({ label: l.label, handle: l.handle })),
};

const strap = { name: site.name, role: site.role };

export default function Pass() {
  const featured = featuredProjects.map(toItem);
  const tiers = [featured.slice(0, 3), featured.slice(3, 6), featured.slice(6)];
  const others = projects.filter((p) => !p.featured).map(toItem);

  return (
    <div className={`${styles.root} ${archivo.variable}`} data-variation="pass">
      <Backdrop color="#2a3cf0" />
      <Tags />
      <main>
        <Hero
          name={site.name}
          role={site.role}
          current={{
            role: experience.role,
            company: experience.company,
            employer: experience.employer,
            href: experience.links[0].href,
          }}
          availability={site.availability}
          email={site.email}
          links={links.map((l) => ({ label: l.label, href: l.href }))}
          copy={badge}
          strap={strap}
        />

        <section id="work" className={styles.work} aria-labelledby="work-title">
          <header className={styles.sectionHead}>
            <h2 id="work-title" className={styles.sectionTitle}>
              Work
            </h2>
            <div className={styles.sectionIntro}>
              <p>{intro.lede}</p>
              <p className={styles.howTo}>
                <span className={styles.hoverOnly}>Point at a name to preview it. Select it to read the case study.</span>
                <span className={styles.touchOnly}>Tap a name to preview it and open the case study.</span>
              </p>
            </div>
          </header>
          <Lineup tiers={tiers} others={others} />
        </section>

        <section id="experience" className={styles.experience} aria-labelledby="experience-title">
          <header className={styles.sectionHead}>
            <h2 id="experience-title" className={styles.sectionTitle}>
              Experience
            </h2>
            <p className={styles.sectionIntro}>
              My current role, full-time: one product, shipped to the web, iOS and Android, with the API and the
              tools the team runs it on.
            </p>
          </header>
          <div className={styles.expGrid}>
            <Laminate>
              <div className={styles.lamHead}>
                <h3 className={styles.lamCompany}>{experience.company}</h3>
                <p className={styles.lamEmployer}>{experience.employer}</p>
              </div>
              <dl className={styles.lamMeta}>
                <div>
                  <dt>Role</dt>
                  <dd>{experience.role}</dd>
                </div>
                <div>
                  <dt>Period</dt>
                  <dd>{experience.period}</dd>
                </div>
                <div>
                  <dt>Based</dt>
                  <dd>{experience.location}</dd>
                </div>
              </dl>
              <p className={styles.lamSummary}>{experience.summary}</p>
              <ul className={styles.figures}>
                {experience.figures.map((f) => (
                  <li key={f.label} className={styles.figure}>
                    <strong>{f.value}</strong>
                    <span>{f.label}</span>
                  </li>
                ))}
              </ul>
              <ul className={styles.areas}>
                {experience.work.map((w) => (
                  <li key={w.title} className={styles.area}>
                    <h4>{w.title}</h4>
                    <p>{w.body}</p>
                  </li>
                ))}
              </ul>
              <ul className={styles.lamLinks}>
                {experience.links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} target="_blank" rel="noopener noreferrer" className={styles.lamLink}>
                      <span>{l.label}</span>
                      <small>{l.note}</small>
                    </a>
                  </li>
                ))}
              </ul>
              <p className={styles.stackLine}>
                <span>Stack</span> {experience.stack.join(", ")}
              </p>
            </Laminate>
            <figure className={styles.screens}>
              <Image
                src="/work/opinionmarket.webp"
                width={1440}
                height={900}
                alt="The OpinionMarket website"
                sizes="(max-width: 900px) 92vw, 40vw"
                className={styles.shotDesktop}
              />
              <Image
                src="/work/opinionmarket-m.webp"
                width={585}
                height={1266}
                alt="The OpinionMarket app on a phone"
                sizes="(max-width: 900px) 40vw, 16vw"
                className={styles.shotMobile}
              />
              <figcaption className={styles.screensCaption}>The website, and the iOS and Android app I built.</figcaption>
            </figure>
          </div>
        </section>

        <section id="about" className={styles.about} aria-labelledby="about-title">
          <div className={styles.aboutGrid}>
            <h2 id="about-title" className={styles.sectionTitle}>
              About
            </h2>
            <div>
              <p className={styles.statement}>{intro.headline}</p>
              <div className={styles.aboutText}>
                {about.map((paragraph) => (
                  <p key={paragraph.slice(0, 32)}>{paragraph}</p>
                ))}
              </div>
            </div>
          </div>
          <ul className={styles.caps}>
            {capabilities.map((c) => (
              <li key={c.area} className={styles.cap}>
                <h3>{c.area}</h3>
                <p>{c.summary}</p>
                <p className={styles.capTools}>{c.tools.join(", ")}</p>
              </li>
            ))}
          </ul>
        </section>

        <Contact name={site.name} email={site.email} availability={site.availability} links={links.map((l) => ({ ...l }))} />
      </main>
    </div>
  );
}
