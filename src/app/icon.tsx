import { ImageResponse } from "next/og";

/** A headlight streak on the night: the site's mark at tab size. */
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 4,
          padding: "0 4px",
          background: "#0b1526",
          borderRadius: 7,
        }}
      >
        <div style={{ height: 5, borderRadius: 3, background: "linear-gradient(90deg, rgba(245,197,24,0), #f5c518 40%, #fff6d8)" }} />
        <div style={{ height: 3, marginLeft: 8, borderRadius: 2, background: "linear-gradient(90deg, #ff4a3d, rgba(255,74,61,0))" }} />
      </div>
    ),
    size,
  );
}
