import { NextResponse } from "next/server";
import { APICallError } from "ai";

import { getUserFromRequest } from "../supabase-server";
import type { AssistantKind } from "./config";
import { consumeAssistantAttempt } from "./events";
import { isAssistantEnabled } from "./flag";

export const RETRY_MESSAGE = "The assistant could not finish that. Please try again in a minute.";

export function jsonError(error: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ error }, { status, headers });
}

/** Checks the feature flag, then the session. With the flag off the route does not exist. */
export async function requireAssistantUser(request: Request) {
  if (!isAssistantEnabled()) return { user: null, isAdmin: false, response: jsonError("Not found", 404) };
  const { user, isAdmin } = await getUserFromRequest(request);
  if (!user) return { user: null, isAdmin: false, response: jsonError("Please sign in first.", 401) };
  return { user, isAdmin: Boolean(isAdmin), response: null };
}

/** Reserves an attempt, or returns the response to send instead of calling the model. */
export async function reserveAttempt(userId: string, kind: AssistantKind) {
  if (!process.env.OPENAI_API_KEY) return jsonError("The AI assistant is not configured.", 503);
  const usage = await consumeAssistantAttempt(userId, kind);
  if (usage.allowed) return null;
  const seconds = Math.max(1, Math.ceil((Date.parse(usage.resets_at) - Date.now()) / 1000));
  return jsonError(
    usage.reason === "site_limit"
      ? "Today's shared AI budget has been used. Try again after midnight New Zealand time."
      : `You have used your ${usage.daily_limit} requests for today. Try again after midnight New Zealand time.`,
    429,
    { "Retry-After": String(seconds) },
  );
}

/** Logs only the error type and status: provider errors can contain the whole prompt. */
export function logAssistantError(kind: AssistantKind, error: unknown) {
  const name = error instanceof Error ? error.name : "UnknownError";
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  console.error("Assistant request failed", { kind, name, status });
}
