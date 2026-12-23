import Link from "next/link";

export default function NotFound() {
  return (
    <div className="case-shell">
      <p className="section-kicker">Error 404</p>
      <h1>This coordinate is empty.</h1>
      <p>The page you asked for is not on this map.</p>
      <p style={{ marginTop: "1.4rem" }}>
        <Link href="/">Return to Arrakis</Link>
      </p>
    </div>
  );
}
