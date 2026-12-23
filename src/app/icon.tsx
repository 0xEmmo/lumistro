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
          background: "#080706",
        }}
      >
        <div
          style={{
            width: 14,
            height: 14,
            border: "2px solid #E6C38E",
            background: "rgba(255, 138, 31, 0.35)",
          }}
        />
      </div>
    ),
    size,
  );
}
