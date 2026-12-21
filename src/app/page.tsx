import Hero from "@/components/Hero";
import Section from "@/components/Section";
import WorkIndex from "@/components/WorkIndex";
import Experience from "@/components/Experience";
import Principles from "@/components/Principles";
import StackSchedule from "@/components/StackSchedule";
import Profile from "@/components/Profile";
import Contact from "@/components/Contact";
import { projects } from "@/content/projects";

export default function Home() {
  return (
    <div className="shell">
      <Hero />

      <Section id="experience" index="01" title="Experience" meta="Where I work">
        <Experience />
      </Section>

      <Section id="work" index="02" title="Selected work" meta={`${projects.length} entries`}>
        <WorkIndex />
      </Section>

      <Section id="approach" index="03" title="Approach" meta="Working rules">
        <Principles />
      </Section>

      <Section id="stack" index="04" title="Stack schedule" meta="Tools & where they're used">
        <StackSchedule />
      </Section>

      <Section id="profile" index="05" title="Profile" meta="Particulars">
        <Profile />
      </Section>

      <Section id="contact" index="06" title="Contact" meta="Open to work">
        <Contact />
      </Section>
    </div>
  );
}
