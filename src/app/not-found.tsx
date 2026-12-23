import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFound() {
  return (
    <div className="shell" style={{ paddingBlock: "clamp(7rem, 16vw, 11rem)" }}>
      <p className="label" style={{ marginBottom: "1.25rem" }}>
        404
      </p>
      <h1 className="display" style={{ fontSize: "var(--step-display)", maxWidth: "10ch", marginBottom: "1.5rem" }}>
        That page is not on the bench.
      </h1>
      <Link href="/" style={{ borderBottom: "1px solid currentColor" }}>
        Back to Lumistro
      </Link>
    </div>
  );
}
