import evalResults from "../../../eval/results.json";
import { getSupabaseAdmin } from "../supabase-server";
import { estimateCostUsd } from "./config";

const WINDOW_DAYS = 30;
const MAX_EVENTS = 1_000;

type EventRow = {
  id: string;
  kind: "ask" | "jd_match";
  status: "ok" | "error";
  outcome: string | null;
  question: string | null;
  tool_calls: string[];
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  grounding_checked: number;
  grounding_failed: number;
  rating: 1 | -1 | null;
  comment: string | null;
  created_at: string;
};

/** Figures for the owner's quality page. User ids are never selected. */
export async function readQuality(now = new Date()) {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("ai_assistant_events")
    .select("id,kind,status,outcome,question,tool_calls,latency_ms,input_tokens,output_tokens,grounding_checked,grounding_failed,rating,comment,created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(MAX_EVENTS);
  if (error) throw new Error("Assistant events could not be read");
  return { windowDays: WINDOW_DAYS, ...summariseEvents(data as EventRow[]), eval: { run: evalResults.run, summary: evalResults.summary } };
}

export function summariseEvents(events: EventRow[]) {
  const total = (pick: (event: EventRow) => number, items = events) => items.reduce((sum, event) => sum + pick(event), 0);
  const jdEvents = events.filter((event) => event.kind === "jd_match");
  const tools = new Map<string, number>();
  for (const name of events.flatMap((event) => event.tool_calls)) tools.set(name, (tools.get(name) || 0) + 1);
  const item = (event: EventRow) => ({
    id: event.id,
    kind: event.kind,
    question: event.question,
    outcome: event.status === "error" ? "error" : event.outcome,
    rating: event.rating,
    comment: event.comment,
    createdAt: event.created_at,
  });
  return {
    totals: {
      requests: events.length,
      errors: events.filter((event) => event.status === "error").length,
      thumbsUp: events.filter((event) => event.rating === 1).length,
      thumbsDown: events.filter((event) => event.rating === -1).length,
      averageLatencyMs: events.length ? Math.round(total((event) => event.latency_ms) / events.length) : 0,
      estimatedCostUsd: estimateCostUsd(total((event) => event.input_tokens), total((event) => event.output_tokens)),
    },
    jdGrounding: { checked: total((event) => event.grounding_checked, jdEvents), failed: total((event) => event.grounding_failed, jdEvents) },
    toolCalls: [...tools].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    recentQuestions: events.filter((event) => event.kind === "ask").slice(0, 30).map(item),
    thumbsDown: events.filter((event) => event.rating === -1).slice(0, 30).map(item),
  };
}

export type Quality = Awaited<ReturnType<typeof readQuality>>;
