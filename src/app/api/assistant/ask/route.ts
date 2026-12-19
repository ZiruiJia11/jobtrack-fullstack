import { NextResponse } from "next/server";
import { z } from "zod";

import { loadOwnApplications } from "@/lib/assistant/applications";
import { askJobTrack } from "@/lib/assistant/ask";
import { ASSISTANT_PROMPT, MAX_HISTORY_MESSAGES, MAX_QUESTION_LENGTH, todayInNewZealand } from "@/lib/assistant/config";
import { recordAssistantEvent } from "@/lib/assistant/events";
import { jsonError, logAssistantError, requireAssistantUser, reserveAttempt, RETRY_MESSAGE } from "@/lib/assistant/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const requestSchema = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(4_000) }))
    .max(MAX_HISTORY_MESSAGES)
    .default([]),
});

export async function POST(request: Request) {
  const { user, response } = await requireAssistantUser(request);
  if (response) return response;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(`Enter a question of up to ${MAX_QUESTION_LENGTH} characters.`, 400);
  const { question, history } = parsed.data;

  const event = { userId: user.id, kind: "ask" as const, question, promptVersion: ASSISTANT_PROMPT };
  let started = 0;
  try {
    const blocked = await reserveAttempt(user.id, "ask");
    if (blocked) return blocked;

    started = performance.now();
    const result = await askJobTrack({
      messages: [...history, { role: "user", text: question }],
      loadApplications: () => loadOwnApplications(request, user.id),
      today: todayInNewZealand(),
      abortSignal: AbortSignal.timeout(50_000),
    });
    const eventId = await recordAssistantEvent({
      ...event,
      status: "ok",
      outcome: result.outcome,
      toolCalls: result.toolCalls,
      usage: result.usage,
      latencyMs: performance.now() - started,
      grounding: { checked: result.checks, failed: result.unknownRefs.length + result.unsupportedDates.length },
    });
    return NextResponse.json({
      eventId,
      outcome: result.outcome,
      answer: result.answer,
      citations: result.citations,
      warnings: result.warnings,
      toolCalls: result.toolCalls,
    });
  } catch (error) {
    logAssistantError("ask", error);
    if (started) await recordAssistantEvent({ ...event, status: "error", latencyMs: performance.now() - started }).catch(() => null);
    return jsonError(RETRY_MESSAGE, 502);
  }
}
