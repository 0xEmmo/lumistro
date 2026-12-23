import { ImageResponse } from "next/og";
import { site, statement } from "@/content/site";

export const alt = `${site.name} — ${site.role}`;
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
          background: "#070605",
          padding: "64px 72px",
          color: "#F6EFE4",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 20,
            letterSpacing: "0.18em",
            color: "#D98A36",
          }}
        >
          <span>ARRAKIS // LUMISTRO</span>
          <span>{site.role}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 78, lineHeight: 0.95 }}>{site.name}</div>
          <div style={{ fontSize: 28, color: "#B8A792", maxWidth: 860 }}>{statement.lede}</div>
        </div>
        <div style={{ fontSize: 20, letterSpacing: "0.14em", color: "#B8A792" }}>{site.email}</div>
      </div>
    ),
    size,
  );
}
