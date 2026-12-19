import { NextResponse } from "next/server";
import { z } from "zod";

import { JD_MATCH_PROMPT, MAX_JD_LENGTH, MIN_JD_LENGTH } from "@/lib/assistant/config";
import { recordAssistantEvent } from "@/lib/assistant/events";
import { jsonError, logAssistantError, requireAssistantUser, reserveAttempt, RETRY_MESSAGE } from "@/lib/assistant/http";
import { matchJobDescription } from "@/lib/assistant/jd-match";
import { MAX_CANDIDATE_TEXT_LENGTH, readCandidateProfile } from "@/lib/candidate-profile-store";

export const runtime = "nodejs";
export const maxDuration = 60;

const requestSchema = z.object({
  jobDescription: z.string().trim().min(MIN_JD_LENGTH).max(MAX_JD_LENGTH),
  cvText: z.string().trim().min(80).max(MAX_CANDIDATE_TEXT_LENGTH).optional(),
});

export async function POST(request: Request) {
  const { user, response } = await requireAssistantUser(request);
  if (response) return response;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const cvProblem = parsed.error.issues.some((issue) => issue.path[0] === "cvText");
    return jsonError(
      cvProblem
        ? `Paste CV text of 80 to ${MAX_CANDIDATE_TEXT_LENGTH.toLocaleString("en-NZ")} characters.`
        : `Paste a job description of ${MIN_JD_LENGTH} to ${MAX_JD_LENGTH.toLocaleString("en-NZ")} characters.`,
      400,
    );
  }

  const event = { userId: user.id, kind: "jd_match" as const, promptVersion: JD_MATCH_PROMPT };
  let started = 0;
  try {
    const cvText = parsed.data.cvText || (await readCandidateProfile(user.id))?.text.trim();
    if (!cvText) return NextResponse.json({ error: "No saved CV was found. Paste your CV text.", needsCv: true }, { status: 409 });

    const blocked = await reserveAttempt(user.id, "jd_match");
    if (blocked) return blocked;

    started = performance.now();
    const { report, usage } = await matchJobDescription({
      cvText,
      jobDescription: parsed.data.jobDescription,
      abortSignal: AbortSignal.timeout(50_000),
    });
    const eventId = await recordAssistantEvent({
      ...event,
      status: "ok",
      outcome: report.usable ? "analysed" : "unusable_jd",
      usage,
      latencyMs: performance.now() - started,
      grounding: report.grounding,
    });
    return NextResponse.json({ eventId, report });
  } catch (error) {
    logAssistantError("jd_match", error);
    if (started) await recordAssistantEvent({ ...event, status: "error", latencyMs: performance.now() - started }).catch(() => null);
    return jsonError(RETRY_MESSAGE, 502);
  }
}
