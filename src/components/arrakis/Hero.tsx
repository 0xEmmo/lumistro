"use client";

import { statement, site } from "@/content/site";
import Seismograph from "./Seismograph";
import Thumper, { strikeAt } from "./Thumper";

export default function Hero() {
  return (
    <section
      id="top"
      className="hero"
      data-hero="true"
      onPointerDown={async (event) => {
        const target = event.target as HTMLElement;
        if (target.closest("a, button, input, textarea")) return;
        await strikeAt(event.clientX, event.clientY);
      }}
    >
      <div className="hero-meta">
        <span>31.95° N</span>
        <span>5.00° W</span>
        <span>Shield Wall sector</span>
      </div>

      <div className="hero-copy">
        <p className="hero-kicker">{statement.kicker}</p>
        <h1 className="hero-name">
          <span>EMMANUEL</span>
          <span>BALOGUN</span>
        </h1>
        <p className="hero-role">{statement.roleLine}</p>
        <p className="hero-lede">{statement.lede}</p>
        <p className="hero-now">
          Currently {site.current.title} at {site.current.company}, building {site.current.product}.
        </p>
      </div>

      <div className="hero-dock">
        <Seismograph />
        <div className="hero-thump">
          <Thumper />
          <p className="hero-hint">Strike the sand or press Space</p>
        </div>
      </div>
    </section>
  );
}
