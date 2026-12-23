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
          background: "#090807",
          color: "#f1eadc",
          padding: "64px 72px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, letterSpacing: "0.16em", textTransform: "uppercase", color: "#b3a894" }}>
          <span>Lumistro</span>
          <span>Rev {site.revision}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 28, color: "#ffb070" }}>{site.role}</div>
          <div style={{ fontSize: 68, lineHeight: 1.05, maxWidth: 980 }}>{statement.headline}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: "#b3a894" }}>
          <span>{site.name}</span>
          <span>{site.location}</span>
        </div>
      </div>
    ),
    size,
  );
}
