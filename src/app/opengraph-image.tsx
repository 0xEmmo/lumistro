import { ImageResponse } from "next/og";
import { site, statement } from "@/content/site";

export const alt = `${site.studio} — ${site.name}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#080706",
          padding: "64px 72px",
          color: "#F5EDE0",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 20,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: "#E6C38E",
          }}
        >
          <span>{site.name}</span>
          <span>{site.role}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 84, letterSpacing: "0.16em", fontWeight: 700 }}>LUMISTRO</div>
          <div style={{ fontSize: 32, color: "#E6C38E" }}>{statement.headline}</div>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 20,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "#E6C38E",
          }}
        >
          <span>Full-stack web platforms</span>
          <span>Mobile applications</span>
        </div>
      </div>
    ),
    size,
  );
}
