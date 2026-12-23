import type { Metadata } from "next";
import { ViewTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { projects, getProject, kindSingular } from "@/content/projects";
import styles from "./case.module.css";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return projects.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) return {};
  return {
    title: `${project.name}: ${project.tagline}`,
    description: project.summary,
    openGraph: { title: project.name, description: project.summary },
  };
}

export default async function CaseStudy({ params }: Params) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) notFound();

  const position = projects.findIndex((p) => p.slug === project.slug);
  const next = projects[(position + 1) % projects.length];

  return (
    <ViewTransition
      enter={{ "nav-forward": "expose-in", "nav-back": "expose-in", default: "none" }}
      exit={{ "nav-forward": "expose-out", "nav-back": "expose-out", default: "none" }}
      default="none"
    >
      <article className={styles.case}>
        <header className={styles.header}>
          <Link href="/#index" transitionTypes={["nav-back"]} className={styles.back}>
            All work
          </Link>
          <p className={styles.kind}>
            {kindSingular[project.kind]}, {project.year}
          </p>
          <h1 className={`display ${styles.title}`} data-stretch="">
            {project.name}
          </h1>
          <p className={styles.tagline}>{project.tagline}</p>
        </header>

        <div className={styles.intro}>
          <p className={styles.summary}>{project.summary}</p>
          <dl className={styles.facts}>
            <div>
              <dt>Role</dt>
              <dd>{project.role}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{project.category}</dd>
            </div>
            <div className={styles.factWide}>
              <dt>Built with</dt>
              <dd>{project.stack.join(", ")}</dd>
            </div>
          </dl>
          {(project.links.live || project.links.repo || project.links.note) && (
            <div className={styles.links}>
              {project.links.live && (
                <a href={project.links.live} target="_blank" rel="noreferrer" className={styles.primary} data-cursor="Visit">
                  Open the live site
                </a>
              )}
              {project.links.repo && (
                <a href={project.links.repo} target="_blank" rel="noreferrer" className={styles.secondary}>
                  Read the code
                </a>
              )}
              {project.links.note && <p className={styles.note}>{project.links.note}</p>}
            </div>
          )}
        </div>

        {project.image && (
          <figure className={styles.plate}>
            <ViewTransition name={`shot-${project.slug}`} share="shot" default="none">
              <div className={styles.plateInner}>
                <Image
                  src={project.image.src}
                  alt={project.image.alt}
                  width={project.image.width}
                  height={project.image.height}
                  sizes="(min-width: 1200px) 88vw, 100vw"
                  priority
                />
              </div>
            </ViewTransition>
            <figcaption>{project.image.caption}</figcaption>
          </figure>
        )}

        <section className={styles.block} aria-labelledby="problem">
          <h2 id="problem" className={styles.blockTitle}>
            The problem
          </h2>
          <p className={styles.problem}>{project.problem}</p>
        </section>

        <section className={styles.block} aria-labelledby="does">
          <h2 id="does" className={styles.blockTitle}>
            What it does
          </h2>
          <ul className={styles.brief}>
            {project.brief.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>

        <section className={styles.block} aria-labelledby="decisions">
          <h2 id="decisions" className={styles.blockTitle}>
            Decisions
          </h2>
          <ol className={styles.decisions}>
            {project.decisions.map((d) => (
              <li key={d.title} className={styles.decision}>
                <h3 className={styles.decisionTitle}>{d.title}</h3>
                <p>{d.body}</p>
                <p className={styles.cost}>
                  <span>What it cost</span>
                  {d.tradeoff}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.block} aria-labelledby="results">
          <h2 id="results" className={styles.blockTitle}>
            Results
          </h2>
          <dl className={styles.outcomes}>
            {project.outcomes.map((o) => (
              <div key={o.label}>
                <dt className="display">{o.value}</dt>
                <dd>{o.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={styles.block} aria-labelledby="limits">
          <h2 id="limits" className={styles.blockTitle}>
            Limits
          </h2>
          <ul className={styles.limits}>
            {project.limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <Link href={`/work/${next.slug}`} transitionTypes={["nav-forward"]} className={styles.next} data-cursor="Next">
          <span className={styles.nextLabel}>Next project</span>
          <span className={`display ${styles.nextName}`}>{next.name}</span>
          <span className={styles.nextTagline}>{next.tagline}</span>
        </Link>
      </article>
    </ViewTransition>
  );
}
