"use client";

import { useEffect } from "react";
import ArrakisStage from "./ArrakisStage";
import Nav from "./Nav";
import Hero from "./Hero";
import FlagshipWork from "./Flagship";
import Archive from "./Archive";
import Capabilities from "./Capabilities";
import Contact from "./Contact";
import { strikeAt } from "./Thumper";

export default function Experience() {
  useEffect(() => {
    const onKey = async (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      event.preventDefault();
      await strikeAt(window.innerWidth * 0.5, window.innerHeight * 0.62);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <ArrakisStage />
      <Nav />
      <main id="main" className="page">
        <Hero />
        <FlagshipWork />
        <Archive />
        <Capabilities />
        <Contact />
      </main>
    </>
  );
}
