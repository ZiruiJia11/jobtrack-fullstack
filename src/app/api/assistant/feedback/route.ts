import { NextResponse } from "next/server";
import { z } from "zod";

import { saveFeedback } from "@/lib/assistant/events";
import { jsonError, requireAssistantUser } from "@/lib/assistant/http";

export const runtime = "nodejs";

const requestSchema = z.object({
  eventId: z.uuid(),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().trim().max(500).default(""),
});

export async function POST(request: Request) {
  const { user, response } = await requireAssistantUser(request);
  if (response) return response;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("That feedback could not be read. Comments can be up to 500 characters.", 400);
  try {
    const { eventId, rating, comment } = parsed.data;
    if (!(await saveFeedback(user.id, eventId, rating, comment))) return jsonError("That answer was not found.", 404);
    return NextResponse.json({ saved: true });
  } catch {
    return jsonError("Your feedback could not be saved. Please try again.", 502);
  }
}
