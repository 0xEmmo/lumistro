import { NextResponse } from "next/server";

export async function GET() {
  const res = await fetch("https://board-lagos.vercel.app/api/hubs", {
    next: { revalidate: 300 },
  });
  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
