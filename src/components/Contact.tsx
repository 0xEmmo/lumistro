import { site } from "@/content/site";
import CopyEmail from "./CopyEmail";
import styles from "./Contact.module.css";

const mailto = `mailto:${site.email}?subject=${encodeURIComponent("Full-stack / mobile app opportunity")}&body=${encodeURIComponent("Hi Emmanuel,\n\nI came across your portfolio. Here is what we are building and the role or project I have in mind:\n\n")}`;

const elsewhere = [
  { name: "GitHub", handle: "@0xEmmo", href: site.links.github },
  { name: "LinkedIn", handle: "Emmanuel Balogun", href: site.links.linkedin },
  { name: "Instagram", handle: "@lumistro_", href: site.links.instagram },
];

export default function Contact() {
  return (
    <section id="contact" className={`band band-signal ${styles.wrap}`}>
      <div className={`shell ${styles.inner}`}>
        <p className={styles.kicker}>05 — Contact</p>
        <h2 className={`display ${styles.title}`}>
          Got an idea?
          <br />
          Let’s build it.
        </h2>
        <p className={styles.lede}>
          Full-time, contract or freelance. Remote or Lagos. Email is the fastest route.
        </p>
        <div className={styles.emailRow}>
          <a href={mailto} className={styles.email}>
            {site.email}
          </a>
          <CopyEmail email={site.email} />
        </div>
        <ul className={styles.links}>
          {elsewhere.map((link) => (
            <li key={link.name}>
              <a href={link.href} target="_blank" rel="noreferrer">
                {link.name}
                <span>{link.handle}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
