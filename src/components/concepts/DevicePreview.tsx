import Image from "next/image";
import type { FeaturedProject } from "@/content/concepts";
import styles from "./DevicePreview.module.css";

type Props = {
  project: FeaturedProject;
  mode?: "both" | "desktop" | "mobile";
  tone?: "light" | "dark";
};

export default function DevicePreview({ project, mode = "both", tone = "light" }: Props) {
  return (
    <div className={`${styles.stage} ${tone === "dark" ? styles.dark : ""}`}>
      {mode !== "mobile" && (
        <figure className={styles.desktop}>
          <div className={styles.chrome}>
            <span />
            <span />
            <span />
            <em>{project.live.replace("https://", "")}</em>
          </div>
          <Image
            src={project.desktop}
            alt={`${project.name} desktop interface`}
            width={1440}
            height={900}
            className={styles.shot}
          />
        </figure>
      )}
      {mode !== "desktop" && (
        <figure className={styles.phone}>
          <div className={styles.notch} />
          <Image
            src={project.mobile}
            alt={`${project.name} mobile interface`}
            width={390}
            height={844}
            className={styles.phoneShot}
          />
        </figure>
      )}
    </div>
  );
}
