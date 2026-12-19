import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { resetDemoAccount } from "@/lib/demo-reset";

export const runtime = "nodejs";
export const maxDuration = 60;

const digest = (value: string) => createHash("sha256").update(value).digest();

// Vercel Cron calls this daily and sends CRON_SECRET as a bearer token.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  const header = request.headers.get("authorization") || "";
  if (!timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }

  try {
    return NextResponse.json(await resetDemoAccount(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Demo reset failed", error);
    return NextResponse.json({ error: "The demo account could not be reset. Check the server log." }, { status: 500 });
  }
}
