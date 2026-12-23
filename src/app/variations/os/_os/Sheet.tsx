"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { site, experience, capabilities, principles, about } from "@/content/site";
import { projects, kindLabels, type Kind } from "@/content/projects";
import { allApps, projectApps, categoryType, hostOf, type OsApp } from "./apps";
import { GlyphMark, Tile, toneVars } from "./Icon";
import styles from "../os.module.css";

type Props = {
  app: OsApp;
  onClose: () => void;
  onCopyEmail: () => Promise<boolean>;
};

/** The inside of an open app. Work keeps a small navigation stack so a project can be pushed on top. */
export default function Sheet({ app, onClose, onCopyEmail }: Props) {
  const [stack, setStack] = useState<string[]>([app.id]);
  const [dir, setDir] = useState<"none" | "push" | "pop">("none");
  const top = allApps[stack[stack.length - 1]] ?? app;
  const prev = stack.length > 1 ? allApps[stack[stack.length - 2]] : null;

  const push = (id: string) => {
    setDir("push");
    setStack((s) => [...s, id]);
  };
  const back = () => {
    if (stack.length > 1) {
      setDir("pop");
      setStack((s) => s.slice(0, -1));
    } else onClose();
  };

  return (
    <>
      <div className={styles.sheetCover} data-sheet-cover style={toneVars(app.tone)} aria-hidden="true">
        <span className={styles.sheetCoverGlyph}>
          <GlyphMark glyph={app.glyph} />
        </span>
      </div>
      <div className={styles.sheetContent} data-sheet-content>
        <div key={`${stack.length}-${top.id}`} className={styles.sheetPage} data-dir={dir} style={toneVars(top.tone)}>
          <div className={styles.appBar} data-drag-close>
            <button
              type="button"
              className={styles.back}
              onClick={back}
              data-autofocus
              ref={(el) => {
                if (el && dir !== "none") el.focus({ preventScroll: true });
              }}
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M12.5 4.5L7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {prev ? prev.label : "Home"}
            </button>
            <span className={styles.appBarTitle}>{top.kind === "project" ? categoryType(top.project!) : top.label}</span>
          </div>
          <AppBody app={top} onPick={push} onCopyEmail={onCopyEmail} />
        </div>
      </div>
      <button
        type="button"
        className={styles.sheetBar}
        onClick={onClose}
        aria-label="Go to the home screen"
        data-drag-close
        data-sheet-bar
      />
    </>
  );
}

function AppBody({
  app,
  onPick,
  onCopyEmail,
}: {
  app: OsApp;
  onPick: (id: string) => void;
  onCopyEmail: () => Promise<boolean>;
}) {
  switch (app.kind) {
    case "project":
      return <ProjectApp app={app} />;
    case "experience":
      return <ExperienceApp app={app} />;
    case "about":
      return <AboutApp app={app} onCopyEmail={onCopyEmail} />;
    case "work":
      return <WorkApp app={app} onPick={onPick} />;
    case "mail":
      return <MailApp app={app} onCopyEmail={onCopyEmail} />;
    default:
      return null;
  }
}

function Hero({ app, title, lede, meta }: { app: OsApp; title: string; lede?: string; meta?: string }) {
  return (
    <header className={styles.appHero}>
      <Tile glyph={app.glyph} tone={app.tone} size="lg" />
      <h2 className={styles.appTitle}>{title}</h2>
      {lede && <p className={styles.appLede}>{lede}</p>}
      {meta && <p className={styles.appMeta}>{meta}</p>}
    </header>
  );
}

function Browser({ src, width, height, alt, url }: { src: string; width: number; height: number; alt: string; url: string }) {
  return (
    <figure className={styles.browser}>
      <div className={styles.browserBar} aria-hidden="true">
        <span className={styles.browserDots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.browserUrl}>{url}</span>
      </div>
      <Image className={styles.shotImg} src={src} width={width} height={height} alt={alt} sizes="(max-width: 600px) 92vw, 360px" />
    </figure>
  );
}

function Chips({ items }: { items: readonly string[] }) {
  return (
    <ul className={styles.chips}>
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  );
}

function ProjectApp({ app }: { app: OsApp }) {
  const p = app.project!;
  const live = p.links.live;
  const repo = p.links.repo;
  return (
    <article>
      <Hero app={app} title={p.name} lede={p.tagline} meta={`${categoryType(p)}, ${p.year}`} />
      {p.image && (
        <Browser src={p.image.src} width={p.image.width} height={p.image.height} alt={p.image.alt} url={live ? hostOf(live) : p.name} />
      )}
      <section className={styles.appSection}>
        <p className={styles.appText}>{p.summary}</p>
      </section>
      {p.outcomes.length > 0 && (
        <section className={styles.appSection}>
          <h3 className={styles.appH3}>Outcomes</h3>
          <dl className={styles.outcomes}>
            {p.outcomes.map((o) => (
              <div key={o.label} className={styles.outcome}>
                <dt className={styles.outVal}>{o.value}</dt>
                <dd className={styles.outLabel}>{o.label}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>Built with</h3>
        <Chips items={p.stack} />
        {!repo && p.links.note && <p className={styles.appNote}>{p.links.note}</p>}
      </section>
      <div className={styles.appActions}>
        {live && (
          <a className={styles.btnPrimary} href={live} target="_blank" rel="noopener noreferrer">
            Open live site
          </a>
        )}
        <Link className={styles.btn} href={`/work/${p.slug}`}>
          View case study
        </Link>
        {repo && (
          <a className={styles.btn} href={repo} target="_blank" rel="noopener noreferrer">
            Source
          </a>
        )}
      </div>
    </article>
  );
}

function ExperienceApp({ app }: { app: OsApp }) {
  return (
    <article>
      <Hero
        app={app}
        title={experience.company}
        lede={`${experience.role} at ${experience.employer}`}
        meta={`${experience.period}. ${experience.location}.`}
      />
      <section className={styles.appSection}>
        <p className={styles.appText}>{experience.summary}</p>
      </section>
      <section className={styles.appSection}>
        <dl className={styles.figures}>
          {experience.figures.map((f) => (
            <div key={f.label} className={styles.figure}>
              <dt className={styles.figVal}>{f.value}</dt>
              <dd className={styles.figLabel}>{f.label}</dd>
            </div>
          ))}
        </dl>
      </section>
      <figure className={styles.phoneShot}>
        <Image
          src="/work/opinionmarket-m.webp"
          width={585}
          height={1266}
          alt="The OpinionMarket mobile app home screen: category tabs, a featured market with its chance chart, and a tab bar with Challenge in the centre"
          sizes="200px"
        />
      </figure>
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>What I work on</h3>
        <ul className={styles.workList}>
          {experience.work.map((w) => (
            <li key={w.title}>
              <h4 className={styles.workTitle}>{w.title}</h4>
              <p className={styles.workBody}>{w.body}</p>
            </li>
          ))}
        </ul>
      </section>
      <Browser
        src="/work/opinionmarket.webp"
        width={1440}
        height={900}
        alt="The OpinionMarket website: a featured market on the Abia State governorship election with a chance chart, a trending list and live market tickers"
        url={hostOf(experience.links[0].href)}
      />
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>Stack</h3>
        <Chips items={experience.stack} />
      </section>
      <div className={styles.appActions}>
        {experience.links.map((l, i) => (
          <a
            key={l.href}
            className={i === 0 ? styles.btnPrimary : styles.btn}
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            title={l.note}
          >
            {i === 0 ? `Open ${l.label}` : l.label}
          </a>
        ))}
      </div>
    </article>
  );
}

function CopyEmail({ onCopyEmail, className }: { onCopyEmail: () => Promise<boolean>; className: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        const ok = await onCopyEmail();
        setState(ok ? "copied" : "failed");
      }}
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Select the address to copy it" : "Copy address"}
    </button>
  );
}

function Elsewhere() {
  return (
    <ul className={styles.elsewhere}>
      {Object.values(site.links).map((l) => (
        <li key={l.href}>
          <a href={l.href} target="_blank" rel="noopener noreferrer">
            <span>{l.label}</span>
            <span className={styles.elsewhereHandle}>{l.handle}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function AboutApp({ app, onCopyEmail }: { app: OsApp; onCopyEmail: () => Promise<boolean> }) {
  return (
    <article>
      <Hero app={app} title={site.name} lede={site.role} meta={site.location} />
      <section className={styles.appSection}>
        {about.map((p) => (
          <p key={p.slice(0, 24)} className={styles.appText}>
            {p}
          </p>
        ))}
      </section>
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>What I build with</h3>
        <ul className={styles.capList}>
          {capabilities.map((c) => (
            <li key={c.area} className={styles.cap}>
              <h4 className={styles.capArea}>{c.area}</h4>
              <p className={styles.capSummary}>{c.summary}</p>
              <Chips items={c.tools} />
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>How I work</h3>
        <ul className={styles.principles}>
          {principles.map((p) => (
            <li key={p.rule}>
              <strong>{p.rule}</strong> {p.note}
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>Contact</h3>
        <p className={styles.contactLine}>
          <a href={`mailto:${site.email}`}>{site.email}</a>
        </p>
        <CopyEmail onCopyEmail={onCopyEmail} className={styles.inlineBtn} />
        <Elsewhere />
      </section>
    </article>
  );
}

function WorkApp({ app, onPick }: { app: OsApp; onPick: (id: string) => void }) {
  const groups = (Object.keys(kindLabels) as Kind[])
    .map((kind) => ({ kind, items: projectApps.filter((a) => a.project?.kind === kind) }))
    .filter((g) => g.items.length > 0);
  return (
    <article>
      <Hero app={app} title="Work" lede={`${projects.length} projects, each written up as a case study.`} />
      {groups.map((g) => (
        <section key={g.kind} className={styles.appSection}>
          <h3 className={styles.appH3}>{kindLabels[g.kind]}</h3>
          <ul className={styles.rows}>
            {g.items.map((a) => (
              <li key={a.id}>
                <button type="button" className={styles.row} onClick={() => onPick(a.id)}>
                  <Tile glyph={a.glyph} tone={a.tone} size="sm" />
                  <span className={styles.rowText}>
                    <span className={styles.rowName}>{a.project!.name}</span>
                    <span className={styles.rowSub}>{a.project!.tagline}</span>
                  </span>
                  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                    <path d="M7.5 4.5L13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

function MailApp({ app, onCopyEmail }: { app: OsApp; onCopyEmail: () => Promise<boolean> }) {
  const [subject, setSubject] = useState("Hello Emmanuel");
  const [body, setBody] = useState("");
  const href = `mailto:${site.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <article>
      <Hero app={app} title="New message" lede="Write it here and it opens in your own mail app, ready to send." />
      <div className={styles.mail}>
        <div className={styles.mailField}>
          <span className={styles.mailLabel}>To</span>
          <span className={styles.mailTo}>{site.email}</span>
          <CopyEmail onCopyEmail={onCopyEmail} className={styles.mailCopy} />
        </div>
        <label className={styles.mailField}>
          <span className={styles.mailLabel}>Subject</span>
          <input className={styles.mailInput} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className={styles.mailBody}>
          <span className={styles.srOnly}>Message</span>
          <textarea
            className={styles.mailText}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Tell me about the role, the team or the product you’re building."
            rows={6}
          />
        </label>
      </div>
      <div className={styles.appActions}>
        <a className={styles.btnPrimary} href={href}>
          Send from your mail app
        </a>
      </div>
      <section className={styles.appSection}>
        <h3 className={styles.appH3}>Elsewhere</h3>
        <Elsewhere />
      </section>
    </article>
  );
}
