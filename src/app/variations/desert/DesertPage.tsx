import Image from "next/image";
import { experience, intro, site } from "@/content/site";
import Scene from "./Scene";
import HeroControls from "./HeroControls";
import CopyEmail from "./CopyEmail";
import TitleFade from "./TitleFade";
import Letterbox from "./Letterbox";
import Captions from "./Captions";
import SwallowZone from "./SwallowZone";
import StormZone from "./StormZone";
import StormVeil from "./StormVeil";
import SpiceVisionControl from "./SpiceVisionControl";
import SandHeading from "./SandHeading";
import SandNameOverlay from "./SandNameOverlay";
import SoundControl from "./SoundControl";
import WorkRide from "./WorkRide";
import { buildSceneData } from "./sceneData";
import { hanken, syncopate } from "./fonts";
import styles from "./desert.module.css";

const firstSentence = (s: string) => s.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? s;

/*
 * Seven scroll zones, top to bottom, each marked data-section (see CONTRACT.md):
 * hero · swallow · experience · stormA · work · stormB · contact.
 * Lane-owned components fill the zones and the fixed overlays; this file is frozen after Phase A.
 */
export default function DesertPage() {
  const data = buildSceneData();
  return (
    <div className={`${styles.root} ${syncopate.variable} ${hanken.variable}`} data-variation="desert">
      <Scene data={data} />
      <SandNameOverlay />
      <StormVeil />
      <Letterbox />
      <div className={styles.content}>
        <section className={styles.hero} data-section="hero" data-scene-stop="hero" aria-labelledby="dd-name">
          <header className={styles.bar} data-scene-avoid>
            <p className={styles.status}>{site.availability}</p>
            <nav className={styles.nav} aria-label="Sections">
              <a href="#experience">Experience</a>
              <a href="#work">Work</a>
              <a href="#contact">Contact</a>
            </nav>
          </header>

          <TitleFade>
            <h1 id="dd-name" className={styles.name} data-scene-avoid data-sand-name>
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

        <SwallowZone />

        <section
          id="experience"
          className={`${styles.section} ${styles.experience}`}
          data-section="experience"
          data-scene-stop="experience"
          aria-labelledby="dd-exp"
        >
          <div className={styles.expText}>
            <SandHeading id="dd-exp" className={styles.sectionTitle}>
              Experience
            </SandHeading>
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

        <StormZone which="A" />

        <section id="work" data-section="work" data-scene-stop="work" aria-labelledby="dd-work">
          <WorkRide projects={data.projects} lede={`${intro.lede} Nine of the products I have shipped, each with a written case study.`} />
        </section>

        <StormZone which="B" />

        <section
          id="contact"
          className={`${styles.section} ${styles.contact}`}
          data-section="contact"
          data-scene-stop="contact"
          aria-labelledby="dd-contact"
        >
          <div className={styles.contactInner}>
            <SandHeading id="dd-contact" className={styles.sectionTitle}>
              Contact
            </SandHeading>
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
      <Captions />
      <SpiceVisionControl />
      <SoundControl placement="dock" />
    </div>
  );
}
