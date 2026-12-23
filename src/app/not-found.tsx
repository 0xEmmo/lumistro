import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Not found",
};

export default function NotFound() {
  return (
    <div className="shell" style={{ paddingBlock: "clamp(5rem, 14vw, 10rem)" }}>
      <p className="label" style={{ marginBottom: "1.25rem" }}>
        404
      </p>
      <h1
        style={{
          fontFamily: "var(--font-display)",
          fontSize: "clamp(2.2rem, 6vw, 4.5rem)",
          letterSpacing: "0.1em",
          maxWidth: "12ch",
          marginBottom: "1.5rem",
        }}
      >
        This path is not on the map.
      </h1>
      <Link
        href="/"
        style={{
          display: "inline-flex",
          borderBottom: "1px solid var(--line-strong)",
          paddingBottom: "0.2rem",
          fontFamily: "var(--font-mono)",
          fontSize: "0.72rem",
          letterSpacing: "0.16em",
          textTransform: "uppercase",
        }}
      >
        Back to Arrakis
      </Link>
    </div>
  );
}
