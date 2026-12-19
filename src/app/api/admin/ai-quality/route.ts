import { NextResponse } from "next/server";

import { jsonError, requireAssistantUser } from "@/lib/assistant/http";
import { readQuality } from "@/lib/assistant/quality";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { isAdmin, response } = await requireAssistantUser(request);
  if (response) return response;
  if (!isAdmin) return jsonError("Admin access required", 403);
  try {
    return NextResponse.json(await readQuality(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("The quality data could not be loaded. Check that sql/ai-assistant.sql has been run.", 503);
  }
}
