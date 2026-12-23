import { ImageResponse } from "next/og";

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
          alignItems: "center",
          justifyContent: "center",
          background: "#070605",
        }}
      >
        <div
          style={{
            width: 14,
            height: 18,
            border: "2px solid #D98A36",
            background: "rgba(217, 138, 54, 0.2)",
          }}
        />
      </div>
    ),
    size,
  );
}
