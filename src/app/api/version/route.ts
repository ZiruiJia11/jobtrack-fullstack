import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Lets the post-deployment check confirm which commit is actually live.
export function GET() {
  return NextResponse.json(
    { commit: process.env.VERCEL_GIT_COMMIT_SHA || null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
