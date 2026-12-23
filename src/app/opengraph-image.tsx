import { ImageResponse } from "next/og";
import { site } from "@/content/site";

/** The share card: the name over a long-exposure road of headlights and taillights. */
export const alt = `${site.name}, ${site.role}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const NIGHT = "#0b1526";
const HEADLIGHT = "#f4eedc";
const DANFO = "#f5c518";
const TAIL = "#ff4a3d";
const FOG = "#94a1b8";

const streaks = [
  { top: 420, h: 3, color: DANFO, from: 0.0, to: 0.95, o: 0.9 },
  { top: 436, h: 2, color: HEADLIGHT, from: 0.1, to: 1, o: 0.6 },
  { top: 452, h: 4, color: DANFO, from: 0.05, to: 0.8, o: 0.55 },
  { top: 492, h: 3, color: TAIL, from: 0.2, to: 1, o: 0.85 },
  { top: 506, h: 2, color: TAIL, from: 0, to: 0.7, o: 0.5 },
  { top: 520, h: 3, color: TAIL, from: 0.3, to: 1, o: 0.4 },
];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          background: NIGHT,
          padding: "64px 72px",
          color: HEADLIGHT,
          fontFamily: "sans-serif",
        }}
      >
        {streaks.map((s, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: s.from * 1200,
              width: (s.to - s.from) * 1200,
              top: s.top,
              height: s.h,
              opacity: s.o,
              background: `linear-gradient(90deg, transparent, ${s.color} 30%, ${s.color} 70%, transparent)`,
              boxShadow: `0 0 18px ${s.color}`,
            }}
          />
        ))}
        <div style={{ display: "flex", fontSize: 26, color: DANFO }}>{site.role}</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 36, fontSize: 132, fontWeight: 800, lineHeight: 0.9, letterSpacing: -4 }}>
          <span>{site.firstName.toUpperCase()}</span>
          <span>{site.lastName.toUpperCase()}</span>
        </div>
        <div style={{ display: "flex", marginTop: "auto", justifyContent: "space-between", fontSize: 24, color: FOG }}>
          <span>{site.location}</span>
          <span>{site.url.replace("https://", "")}</span>
        </div>
      </div>
    ),
    size,
  );
}
