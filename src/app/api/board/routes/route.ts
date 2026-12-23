import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const incoming = request.nextUrl.searchParams;
  const params = new URLSearchParams();
  const from = incoming.get("from");
  const to = incoming.get("to");
  const modePref = incoming.get("modePref");
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (modePref) params.set("modePref", modePref);

  const res = await fetch(`https://board-lagos.vercel.app/api/routes?${params}`, {
    cache: "no-store",
  });
  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
