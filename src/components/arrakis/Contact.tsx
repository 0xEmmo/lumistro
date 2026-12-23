import { site } from "@/content/site";
import CopyEmail from "./CopyEmail";

const links = [
  { name: "GitHub", href: site.links.github, handle: "0xEmmo" },
  { name: "LinkedIn", href: site.links.linkedin, handle: "Emmanuel Balogun" },
  { name: "Instagram", href: site.links.instagram, handle: "@lumistro_" },
];

export default function Contact() {
  return (
    <section id="contact" className="section contact" data-section="contact">
      <header className="section-head">
        <p className="section-kicker">Contact</p>
        <h2>Write if the work should exist.</h2>
      </header>
      <div className="contact-grid">
        <div>
          <p className="contact-lede">
            Full-stack and mobile product work — interface, application, and the systems that keep it running.
          </p>
          <div className="email-row">
            <a href={`mailto:${site.email}`} className="email-link" data-email={site.email}>
              {site.email}
            </a>
            <CopyEmail email={site.email} />
          </div>
        </div>
        <ul className="socials">
          {links.map((link) => (
            <li key={link.name}>
              <a href={link.href} target="_blank" rel="noreferrer">
                <span>{link.name}</span>
                <span>{link.handle}</span>
                <span aria-hidden="true">↗</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <footer className="colophon">
        <span>{site.name}</span>
        <span>{site.studio}</span>
        <span>{site.role}</span>
      </footer>
    </section>
  );
}
