import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: "80svh",
        display: "grid",
        alignContent: "center",
        gap: "1.5rem",
        padding: "calc(var(--nav-h) + 3rem) var(--gutter) 4rem",
      }}
    >
      <p style={{ color: "var(--danfo)", fontSize: "var(--t-small)" }}>Error 404</p>
      <h1 className="display" style={{ fontSize: "var(--t-h1)", maxWidth: "12ch" }}>
        No route goes to this page
      </h1>
      <p style={{ maxWidth: "40ch", color: "var(--fog)", fontSize: "var(--t-lead)" }}>
        The address may be mistyped, or the page has moved. The work is all on the home page.
      </p>
      <Link href="/" className="ink-link" style={{ justifySelf: "start", fontSize: "var(--t-lead)", color: "var(--danfo)" }}>
        Go to the home page
      </Link>
    </div>
  );
}
