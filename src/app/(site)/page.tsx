import { ViewTransition } from "react";
import Hero from "@/components/Hero";
import Now from "@/components/Now";
import Reel from "@/components/Reel";
import Index from "@/components/Index";
import About from "@/components/About";

export default function Home() {
  return (
    <ViewTransition
      enter={{ "nav-back": "expose-in", "nav-forward": "expose-in", default: "none" }}
      exit={{ "nav-back": "expose-out", "nav-forward": "expose-out", default: "none" }}
      default="none"
    >
      <div>
        <Hero />
        <Now />
        <Reel />
        <Index />
        <About />
      </div>
    </ViewTransition>
  );
}
