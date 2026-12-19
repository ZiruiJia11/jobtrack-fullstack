import { getSupabaseAdmin } from "../supabase-server";
import { assistantModelName, dailyLimits, type AssistantKind } from "./config";
import { redactPii } from "./redact";

const MAX_STORED_QUESTION = 300;
const MAX_COMMENT = 500;

export type AssistantEvent = {
  userId: string;
  kind: AssistantKind;
  status: "ok" | "error";
  promptVersion: string;
  latencyMs: number;
  outcome?: string;
  question?: string;
  toolCalls?: string[];
  usage?: { inputTokens: number; outputTokens: number };
  grounding?: { checked: number; failed: number };
};

/** Reserves one request before the model is called. Throws if it cannot be recorded. */
export async function consumeAssistantAttempt(userId: string, kind: AssistantKind) {
  const limits = dailyLimits(kind);
  const { data, error } = await getSupabaseAdmin().rpc("consume_ai_assistant_attempt", {
    p_user_id: userId,
    p_kind: kind,
    p_user_limit: limits.user,
    p_site_limit: limits.site,
  });
  if (error || !data?.[0]) throw new Error("Assistant usage could not be recorded");
  return data[0] as { allowed: boolean; used: number; daily_limit: number; resets_at: string; reason: string };
}

/**
 * Saves metadata about one answer and returns its id, or null when saving
 * fails. A lost record must not cost the user their answer.
 */
export async function recordAssistantEvent(event: AssistantEvent) {
  const { data, error } = await getSupabaseAdmin()
    .from("ai_assistant_events")
    .insert({
      user_id: event.userId,
      kind: event.kind,
      status: event.status,
      outcome: event.outcome ?? null,
      question: event.question ? redactPii(event.question).slice(0, MAX_STORED_QUESTION) : null,
      tool_calls: event.toolCalls ?? [],
      model: assistantModelName(),
      prompt_version: event.promptVersion,
      latency_ms: Math.round(event.latencyMs),
      input_tokens: event.usage?.inputTokens ?? 0,
      output_tokens: event.usage?.outputTokens ?? 0,
      grounding_checked: event.grounding?.checked ?? 0,
      grounding_failed: event.grounding?.failed ?? 0,
    })
    .select("id")
    .single();
  if (error) {
    console.error("Assistant event not saved", error.code);
    return null;
  }
  return data.id as string;
}

/** Saves a rating on the user's own answer. Returns false when there is no such answer. */
export async function saveFeedback(userId: string, eventId: string, rating: 1 | -1, comment: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("ai_assistant_events")
    .update({ rating, comment: comment ? redactPii(comment).slice(0, MAX_COMMENT) : null })
    .eq("id", eventId)
    .eq("user_id", userId)
    .select("id");
  if (error) throw new Error("Feedback could not be saved");
  return data.length > 0;
}
