import { capabilities } from "@/content/site";

export default function Capabilities() {
  return (
    <section id="stack" className="section" data-section="stack">
      <header className="section-head">
        <p className="section-kicker">Act IV — Capabilities</p>
        <h2>Four pillars. One practice.</h2>
      </header>
      <div className="cap-grid">
        {capabilities.map((cap) => (
          <article key={cap.id} className="cap-card">
            <p className="flag-index">{cap.id}</p>
            <h3>{cap.title}</h3>
            <p>{cap.body}</p>
            <ul>
              {cap.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
