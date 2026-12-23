import { site } from "@/content/site";
import styles from "./Colophon.module.css";

export default function Colophon() {
  return (
    <footer className={styles.footer}>
      <div className={`shell ${styles.inner}`}>
        <div>
          <p className={`display ${styles.name}`}>Lumistro</p>
          <p className={styles.meta}>
            {site.name} · {site.role} · {site.location}
          </p>
        </div>
        <p className={styles.meta}>
          Rev {site.revision} · © {new Date().getFullYear()}
        </p>
      </div>
    </footer>
  );
}
