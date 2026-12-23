import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { projects, getProject } from "@/content/projects";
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
    title: `${project.name} — ${project.tagline}`,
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
    <article className={`band band-paper ${styles.page}`}>
      <div className="shell">
        <nav className={styles.breadcrumb}>
          <Link href="/#work" className={styles.back}>
            ← Work archive
          </Link>
          <span className="label">
            {project.index} / {String(projects.length).padStart(2, "0")}
          </span>
        </nav>

        <header className={styles.header}>
          <p className={styles.category}>
            <span>{project.index}</span>
            {project.category}
          </p>
          <h1 className={`display ${styles.title}`}>{project.name}</h1>
          <p className={`serif ${styles.tagline}`}>{project.tagline}</p>
          <p className={styles.summary}>{project.summary}</p>

          <dl className={styles.metaBar}>
            <div>
              <dt className="label">Year</dt>
              <dd>{project.year}</dd>
            </div>
            <div>
              <dt className="label">Role</dt>
              <dd>{project.role}</dd>
            </div>
            <div className={styles.metaWide}>
              <dt className="label">Stack</dt>
              <dd>{project.stack.join(" · ")}</dd>
            </div>
          </dl>

          <div className={styles.links}>
            {project.links.live && (
              <a href={project.links.live} target="_blank" rel="noreferrer" className={styles.linkPrimary}>
                Open live site
              </a>
            )}
            {project.links.prototype && (
              <a href={project.links.prototype} target="_blank" rel="noreferrer" className={styles.linkSecondary}>
                Open prototype
              </a>
            )}
            {project.links.repo && (
              <a href={project.links.repo} target="_blank" rel="noreferrer" className={styles.linkSecondary}>
                Source
              </a>
            )}
            {project.links.note && <p className={styles.linkNote}>{project.links.note}</p>}
          </div>
        </header>

        {project.image && (
          <figure className={styles.plate}>
            <div className={styles.plateFrame}>
              <Image
                src={project.image.src}
                width={project.image.width}
                height={project.image.height}
                alt={project.image.alt}
                sizes="(min-width: 1200px) 1100px, 100vw"
              />
            </div>
            <figcaption className={styles.plateCaption}>{project.image.caption}</figcaption>
          </figure>
        )}

        <section className={styles.block}>
          <p className="label">A — The problem</p>
          <p className={`serif ${styles.problem}`}>{project.problem}</p>
        </section>

        <section className={styles.block}>
          <p className="label">B — What it does</p>
          <ul className={styles.brief}>
            {project.brief.map((item, i) => (
              <li key={item}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.block}>
          <p className="label">C — Decisions & trade-offs</p>
          <ol className={styles.decisions}>
            {project.decisions.map((decision, i) => (
              <li key={decision.title}>
                <span>D-{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h2 className={`serif ${styles.decisionTitle}`}>{decision.title}</h2>
                  <p>{decision.body}</p>
                  <p className={styles.tradeoff}>
                    <strong>Trade-off</strong>
                    {decision.tradeoff}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.block}>
          <p className="label">D — Outcome</p>
          <div className={styles.outcomes}>
            {project.outcomes.map((outcome) => (
              <div key={outcome.label}>
                <p className={`display ${styles.outcomeValue}`}>{outcome.value}</p>
                <p>{outcome.label}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.block}>
          <p className="label">E — Known limits</p>
          <ul className={styles.limits}>
            {project.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </section>

        <nav className={styles.next}>
          <Link href={`/work/${next.slug}`}>
            <span className="label">Next — {next.index}</span>
            <strong className="serif">{next.name}</strong>
            <span>{next.tagline}</span>
          </Link>
        </nav>
      </div>
    </article>
  );
}
