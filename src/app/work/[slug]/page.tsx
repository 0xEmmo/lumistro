import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { flagships } from "@/content/flagships";
import { projects, type Project } from "@/content/projects";
import ArrakisStage from "@/components/arrakis/ArrakisStage";

type Params = { params: Promise<{ slug: string }> };

const allWork: Project[] = [...flagships, ...projects];

function getWork(slug: string) {
  return allWork.find((item) => item.slug === slug);
}

export function generateStaticParams() {
  return allWork.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const project = getWork(slug);
  if (!project) return {};
  return {
    title: `${project.name} — ${project.tagline}`,
    description: project.summary,
    openGraph: { title: project.name, description: project.summary },
  };
}

export default async function CaseStudy({ params }: Params) {
  const { slug } = await params;
  const project = getWork(slug);
  if (!project) notFound();

  const flagship = flagships.find((item) => item.slug === project.slug);
  const position = allWork.findIndex((item) => item.slug === project.slug);
  const next = allWork[(position + 1) % allWork.length];

  return (
    <>
      <ArrakisStage />
      <article className="case-shell">
        <p className="section-kicker">
          <Link href="/#archive">Archive</Link> · {project.index}
        </p>
        <h1>{project.name}</h1>
        <p>{project.tagline}</p>
        <p style={{ marginTop: "0.8rem" }}>{project.summary}</p>

        <div className="case-meta">
          <div>Year — {project.year}</div>
          <div>Role — {project.role}</div>
          <div>Stack — {project.stack.join(" · ")}</div>
        </div>

        <div className="flag-actions">
          {project.links.live && (
            <a href={project.links.live} target="_blank" rel="noreferrer">
              Open live ↗
            </a>
          )}
          {flagship?.prototype && (
            <a href={flagship.prototype} target="_blank" rel="noreferrer">
              Prototype ↗
            </a>
          )}
          {project.links.repo && (
            <a href={project.links.repo} target="_blank" rel="noreferrer">
              Source ↗
            </a>
          )}
        </div>
        {project.links.note && <p>{project.links.note}</p>}

        {project.image && (
          <figure style={{ marginTop: "2rem" }}>
            <Image
              src={project.image.src}
              width={project.image.width}
              height={project.image.height}
              alt={project.image.alt}
              sizes="(min-width: 980px) 900px, 100vw"
            />
            <figcaption style={{ marginTop: "0.6rem", color: "var(--sand)", fontSize: "0.85rem" }}>
              {project.image.caption}
            </figcaption>
          </figure>
        )}

        <section className="case-block">
          <h2>The problem</h2>
          <p>{project.problem}</p>
        </section>

        <section className="case-block">
          <h2>What it does</h2>
          <ul>
            {project.brief.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="case-block">
          <h2>Decisions</h2>
          {project.decisions.map((decision) => (
            <div key={decision.title} style={{ marginBottom: "1.2rem" }}>
              <h3 style={{ color: "var(--bone)", marginBottom: "0.4rem" }}>{decision.title}</h3>
              <p>{decision.body}</p>
              <p style={{ marginTop: "0.4rem" }}>Trade-off — {decision.tradeoff}</p>
            </div>
          ))}
        </section>

        <section className="case-block">
          <h2>Outcome</h2>
          <ul>
            {project.outcomes.map((outcome) => (
              <li key={outcome.label}>
                {outcome.value} — {outcome.label}
              </li>
            ))}
          </ul>
        </section>

        <section className="case-block">
          <h2>Known limits</h2>
          <ul>
            {project.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </section>

        <p style={{ marginTop: "2.5rem" }}>
          <Link href={`/work/${next.slug}`}>Next — {next.name}</Link>
        </p>
      </article>
    </>
  );
}
